document.addEventListener('DOMContentLoaded', () => {
    // DOM Elements - Core Containers
    const currencyTrigger = document.getElementById('currency-trigger');
    const currencyOptions = document.getElementById('currency-options');
    const currencyDisplay = document.getElementById('current-currency-display');
    const currencyOptionElements = document.querySelectorAll('.currency-option');

    const personsContainer = document.getElementById('persons-container');
    const incomeStatsContainer = document.getElementById('income-stats-container');
    const addPersonBtn = document.getElementById('add-person-btn');

    const expensesList = document.getElementById('expenses-list');
    const addExpenseBtn = document.getElementById('add-expense-btn');

    const resultsContainer = document.getElementById('results-container');

    // Currency State
    let currentCurrency = 'USD';

    // Dynamic Persons Data Model
    let persons = [];
    let nextPersonId = 0;
    const MIN_PERSONS = 2;

    const INITIAL_EXPENSE_LINES = 3;
    let nextExpenseNumber = 1;

    // Everything is saved under this localStorage key, only in the user's browser
    const STORAGE_KEY = 'fairshare';

    function formatCurrency(value) {
        return new Intl.NumberFormat(getLanguageFromCurrency(currentCurrency), { style: 'currency', currency: currentCurrency }).format(value);
    }

    // Convert an input value to whole cents; empty, invalid and negative values count as 0
    function toCents(value) {
        return Math.max(0, Math.round((parseFloat(value) || 0) * 100));
    }

    // Split a total by income so the shares always add up to exactly the total.
    // Cents left over from rounding down go to the largest remainders.
    function splitCents(totalCents, incomes) {
        const totalIncome = incomes.reduce((sum, cents) => sum + cents, 0);
        if (totalIncome === 0) return incomes.map(() => 0);

        const exact = incomes.map(cents => totalCents * cents / totalIncome);
        const shares = exact.map(Math.floor);
        const leftover = totalCents - shares.reduce((sum, cents) => sum + cents, 0);

        exact
            .map((value, i) => ({ i, remainder: value - shares[i] }))
            .sort((a, b) => b.remainder - a.remainder)
            .slice(0, leftover)
            .forEach(({ i }) => shares[i]++);

        return shares;
    }

    function calculate() {
        // Calculate income in cents for each person
        const personIncomes = persons.map(person => {
            const input = document.querySelector(`input[data-person-id="${person.id}"]`);
            return {
                id: person.id,
                cents: toCents(input?.value)
            };
        });

        // Total income in cents
        const totalIncomeCents = personIncomes.reduce((sum, p) => sum + p.cents, 0);

        // Calculate percentages for each person
        const personPercentages = personIncomes.map(p => ({
            id: p.id,
            percent: totalIncomeCents > 0 ? (p.cents / totalIncomeCents) * 100 : 0
        }));

        // Update total income display
        const totalIncomeSpan = document.getElementById('total-income');
        if (totalIncomeSpan) {
            totalIncomeSpan.textContent = formatCurrency(totalIncomeCents / 100);
        }

        // Update income percentage stats for each person
        personPercentages.forEach(pp => {
            const percentSpan = document.querySelector(`span[data-person-percent-id="${pp.id}"]`);
            if (percentSpan) {
                percentSpan.textContent = `${pp.percent.toFixed(2)}%`;
            }
        });

        // Calculate total expenses in cents
        let totalExpensesCents = 0;
        const expenseInputs = document.querySelectorAll('.expense-amount');
        expenseInputs.forEach(input => {
            totalExpensesCents += toCents(input.value);
        });

        const totalExpensesSpanElement = document.getElementById('total-expenses');
        if (totalExpensesSpanElement) {
            totalExpensesSpanElement.textContent = formatCurrency(totalExpensesCents / 100);
        }

        // Calculate final shares for each person
        const shares = splitCents(totalExpensesCents, personIncomes.map(p => p.cents));
        personIncomes.forEach((p, i) => {
            const shareDiv = document.querySelector(`div[data-person-share-id="${p.id}"]`);
            if (shareDiv) {
                shareDiv.textContent = formatCurrency(shares[i] / 100);
            }
        });
    }

    function createExpenseRow(name, amount) {
        const row = document.createElement('div');
        row.className = 'expense-item';

        row.innerHTML = `
            <input type="text" class="expense-name" placeholder="Expense name" aria-label="Expense name">
            <input type="number" class="expense-amount" placeholder="0.00" aria-label="Amount" min="0" step="any">
            <button class="remove-btn" title="Remove expense" aria-label="Remove expense">×</button>
        `;

        // Names can come from the user, so set them as values and never as HTML
        row.querySelector('.expense-name').value = name;

        const removeBtn = row.querySelector('.remove-btn');
        removeBtn.addEventListener('click', () => {
            row.remove();
            calculate();
            saveState();
        });

        const amountInput = row.querySelector('.expense-amount');
        amountInput.value = amount;
        amountInput.addEventListener('input', () => {
            // Filling in the last line adds a new empty one below it
            if (row === expensesList.lastElementChild && parseFloat(amountInput.value) > 0) {
                addExpenseRow();
            }
            calculate();
        });

        return row;
    }

    function addExpenseRow(name = `Cost ${nextExpenseNumber++}`, amount = '') {
        expensesList.appendChild(createExpenseRow(name, amount));
    }

    function saveState() {
        const expenses = [...expensesList.querySelectorAll('.expense-item')].map(row => ({
            name: row.querySelector('.expense-name').value,
            amount: row.querySelector('.expense-amount').value
        }));

        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                currency: currentCurrency, persons, nextPersonId, expenses, nextExpenseNumber
            }));
        } catch {
            // Storage can be blocked or full; the app still works without it
        }
    }

    // Returns the saved state, or null if there is none or it can't be used
    function loadState() {
        try {
            const state = JSON.parse(localStorage.getItem(STORAGE_KEY));
            const valid = state
                && state.persons.length >= MIN_PERSONS
                && state.persons.every(p => Number.isInteger(p.id) && typeof p.name === 'string')
                && Array.isArray(state.expenses)
                && Number.isInteger(state.nextPersonId)
                && Number.isInteger(state.nextExpenseNumber)
                && [...currencyOptionElements].some(opt => opt.dataset.value === state.currency);
            return valid ? state : null;
        } catch {
            return null;
        }
    }

    // Show the saved state, or the empty defaults when there is none
    function applyState(state) {
        expensesList.innerHTML = '';

        if (state) {
            persons = state.persons;
            nextPersonId = state.nextPersonId;
            nextExpenseNumber = state.nextExpenseNumber;
            state.expenses.forEach(exp => addExpenseRow(exp.name, exp.amount));
        } else {
            persons = Array.from({ length: MIN_PERSONS }, (_, id) => ({ id, name: defaultPersonName(id), income: 0 }));
            nextPersonId = MIN_PERSONS;
            nextExpenseNumber = 1;
            for (let i = 0; i < INITIAL_EXPENSE_LINES; i++) {
                addExpenseRow();
            }
        }

        renderPersons();
        updateCurrencyUI(state ? state.currency : detectDefaultCurrency());
    }

    function clearData() {
        if (!confirm('Clear all names, incomes and costs? This cannot be undone.')) return;

        try {
            localStorage.removeItem(STORAGE_KEY);
        } catch {
            // Nothing is stored when storage is blocked
        }
        applyState(null);
    }

    function renderPersonInputs() {
        personsContainer.innerHTML = '';

        persons.forEach((person) => {
            const inputField = document.createElement('div');
            inputField.className = 'input-field';

            const header = document.createElement('div');
            header.className = 'person-header';

            const nameInput = document.createElement('input');
            nameInput.type = 'text';
            nameInput.className = 'person-name-input';
            nameInput.value = person.name;
            nameInput.placeholder = defaultPersonName(person.id);
            nameInput.maxLength = 30;
            nameInput.title = 'Click to rename';
            nameInput.setAttribute('aria-label', 'Name');
            nameInput.addEventListener('input', () => {
                person.name = nameInput.value.trim() || defaultPersonName(person.id);
                updatePersonNames();
            });
            header.appendChild(nameInput);

            if (persons.length > MIN_PERSONS) {
                const removeBtn = document.createElement('button');
                removeBtn.type = 'button';
                removeBtn.className = 'remove-btn';
                removeBtn.textContent = '×';
                removeBtn.title = 'Remove person';
                removeBtn.setAttribute('aria-label', 'Remove person');
                removeBtn.addEventListener('click', () => removePerson(person.id));
                header.appendChild(removeBtn);
            }

            const input = document.createElement('input');
            input.type = 'number';
            input.step = 'any';
            input.className = 'person-income-input';
            input.setAttribute('data-person-id', person.id);
            input.value = person.income || '';
            input.placeholder = '0.00';
            input.min = '0';
            input.addEventListener('input', (e) => {
                // Update the persons data model with the new income value
                const personObj = persons.find(p => p.id === person.id);
                if (personObj) {
                    personObj.income = parseFloat(e.target.value) || 0;
                }
                calculate();
            });

            inputField.appendChild(header);
            inputField.appendChild(input);
            personsContainer.appendChild(inputField);
        });
    }

    function renderIncomeStats() {
        incomeStatsContainer.innerHTML = '';

        // Total combined stat box
        const totalBox = document.createElement('div');
        totalBox.className = 'stat-box';
        totalBox.innerHTML = `
            <span class="stat-label">Total Combined</span>
            <span class="stat-value" id="total-income">0</span>
        `;
        incomeStatsContainer.appendChild(totalBox);

        // Ratio stat box for each person
        persons.forEach(person => {
            const ratioBox = document.createElement('div');
            ratioBox.className = 'stat-box p-ratio-box';
            ratioBox.innerHTML = `
                <span class="stat-label"><span data-person-name-id="${person.id}"></span> Ratio</span>
                <span class="stat-value" data-person-percent-id="${person.id}">0%</span>
            `;
            incomeStatsContainer.appendChild(ratioBox);
        });
    }

    function renderResults() {
        resultsContainer.innerHTML = '';

        persons.forEach(person => {
            const resultBox = document.createElement('div');
            resultBox.className = 'result-box';
            resultBox.innerHTML = `
                <span class="result-label"><span data-person-name-id="${person.id}"></span> Contribution</span>
                <div class="result-amount" data-person-share-id="${person.id}">0</div>
            `;
            resultsContainer.appendChild(resultBox);
        });
    }

    function defaultPersonName(id) {
        return `Person ${String(id + 1).padStart(2, '0')}`;
    }

    // Names are typed by the user, so set them as text and never as HTML
    function updatePersonNames() {
        persons.forEach(person => {
            document.querySelectorAll(`[data-person-name-id="${person.id}"]`).forEach(el => {
                el.textContent = person.name;
            });
            document.querySelector(`input[data-person-id="${person.id}"]`)
                .setAttribute('aria-label', `${person.name} income`);
        });
    }

    function renderPersons() {
        renderPersonInputs();
        renderIncomeStats();
        renderResults();
        updatePersonNames();
        calculate();
    }

    function addPerson() {
        persons.push({ id: nextPersonId, name: defaultPersonName(nextPersonId), income: 0 });
        nextPersonId++;
        renderPersons();
        saveState();
    }

    function removePerson(id) {
        persons = persons.filter(person => person.id !== id);
        renderPersons();
        saveState();
    }

// --- Currency Auto-Detection Logic ---
    function detectDefaultCurrency() {
        const [language, region] = (navigator.language || 'en-US').split('-');
        if (language === 'sv' && region !== 'FI') return 'SEK';
        if (['nb', 'nn', 'no'].includes(language)) return 'NOK';
        if (language === 'da') return 'DKK';
        if (region === 'US') return 'USD';
        return 'EUR';
    }
	
	function getLanguageFromCurrency(currency) {
        if (currency.startsWith('SEK')) return 'sv-SE';
        if (currency.startsWith('NOK')) return 'no-NO';
        if (currency.startsWith('DKK')) return 'da-DK';
        return 'en-US';
    }

    function updateCurrencyUI(currency) {
        currentCurrency = currency;

        // Map currency code to readable label
        const labels = {
            'USD': 'USD ($)',
            'EUR': 'EUR (€)',
            'SEK': 'SEK (kr)',
            'NOK': 'NOK (kr)',
            'DKK': 'DKK (kr)'
        };
        currencyDisplay.textContent = labels[currency] || currency;

        // Update active class in options
        currencyOptionElements.forEach(opt => {
            opt.classList.toggle('active', opt.dataset.value === currency);
        });

        calculate();
    }

    // --- Currency Selector Listeners ---
    function setCurrencyMenuOpen(open) {
        currencyOptions.classList.toggle('open', open);
        currencyTrigger.setAttribute('aria-expanded', open);
    }

    currencyTrigger.addEventListener('click', () => {
        setCurrencyMenuOpen(!currencyOptions.classList.contains('open'));
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && currencyOptions.classList.contains('open')) {
            setCurrencyMenuOpen(false);
            currencyTrigger.focus();
        }
    });

    currencyOptionElements.forEach(option => {
        option.addEventListener('click', () => {
            updateCurrencyUI(option.dataset.value);
            saveState();
            setCurrencyMenuOpen(false);
            currencyTrigger.focus();
        });
    });

    // Close dropdown when clicking outside
    document.addEventListener('click', (e) => {
        if (!currencyTrigger.contains(e.target) && !currencyOptions.contains(e.target)) {
            setCurrencyMenuOpen(false);
        }
    });

    // --- Expense & Person Management Listeners ---
    addExpenseBtn.addEventListener('click', () => {
        addExpenseRow();
        calculate();
        saveState();
    });

    addPersonBtn.addEventListener('click', addPerson);

    document.getElementById('clear-data-btn').addEventListener('click', clearData);

    // Runs after each field's own handler, so the state is up to date
    document.addEventListener('input', saveState);

    // --- Initialization ---
    applyState(loadState());
});
