const fs = require('fs');
const path = require('path');
const { readJsonSafe, writeJsonAtomic } = require('./json_storage');
require('dotenv').config();

const CONFIG_FILE = path.join(__dirname, 'store_config.json');

const PRESETS = {
    goyal: {
        id: 'goyal',
        name: 'Goyal - House Of Fashion POS',
        engine: 'mssql',
        server: 'localhost',
        instanceName: 'SQLEXPRESS',
        database: 'RPD_AVATAR01_NEW_ST_POS',
        trustedConnection: true,
        user: '',
        password: '',
        port: 1433
    },
    cobb: {
        id: 'cobb',
        name: 'Cobb / WizApp Retail POS',
        engine: 'mssql',
        server: 'localhost',
        instanceName: 'SQLEXPRESS',
        database: 'RPD_AVATAR01_NEW_ST_POS',
        trustedConnection: true,
        user: '',
        password: '',
        port: 1433
    },
    busy: {
        id: 'busy',
        name: 'Busy Accounting',
        engine: 'mssql',
        server: 'localhost',
        instanceName: '',
        database: '',
        trustedConnection: true,
        user: 'sa',
        password: '',
        port: 1433
    },
    marg: {
        id: 'marg',
        name: 'Marg ERP 9+',
        engine: 'mssql',
        server: 'localhost',
        instanceName: '',
        database: '',
        trustedConnection: false,
        user: 'sa',
        password: '',
        port: 1433
    },
    custom_mssql: {
        id: 'custom_mssql',
        name: 'Custom Microsoft SQL Server',
        engine: 'mssql',
        server: 'localhost',
        instanceName: 'SQLEXPRESS',
        database: '',
        trustedConnection: true,
        user: 'sa',
        password: '',
        port: 1433
    },
    custom_mysql: {
        id: 'custom_mysql',
        name: 'Custom MySQL / MariaDB',
        engine: 'mysql',
        server: 'localhost',
        port: 3306,
        database: '',
        user: 'root',
        password: ''
    }
};

function getDefaultConfig() {
    return {
        configured: true,
        presetId: 'goyal',
        firmBrand: process.env.FIRM_BRAND || 'Goyal - House Of Fashion',
        storeProfile: {
            firmBrand: process.env.FIRM_BRAND || 'Goyal - House Of Fashion',
            storeName: process.env.STORE_NAME || 'Goyal - House Of Fashion (Pundri Flagship)',
            storeId: process.env.STORE_ID || 'DEMO_STORE_001',
            code: process.env.STORE_CODE || 'GHOF01',
            branch: process.env.STORE_BRANCH || 'Pundri Flagship',
            city: process.env.STORE_CITY || 'Pundri',
            ownerPhones: ['9138122820', '8708788707', '9034522000', '9466422821'],
            currency: '₹'
        },
        operatingExpenses: {
            rent: Number(process.env.STORE_RENT) || 40000,
            staffSalaries: Number(process.env.STORE_STAFF_SALARIES) || 45000,
            electricity: Number(process.env.STORE_ELECTRICITY) || 15000,
            miscExpenses: Number(process.env.STORE_MISC_EXPENSES) || 10000,
            franchiseRoyalty: Number(process.env.STORE_ROYALTY) || 0,
            targetMarginPct: Number(process.env.STORE_MARGIN_PCT) || 27,
            dailyTargetSales: Number(process.env.STORE_DAILY_TARGET) || 50000,
            monthlyTargetSales: Number(process.env.STORE_MONTHLY_TARGET) || 1500000
        },
        database: {
            engine: 'mssql',
            server: process.env.DB_SERVER || 'localhost',
            instanceName: process.env.DB_INSTANCE || 'SQLEXPRESS',
            database: process.env.DB_NAME || 'RPD_AVATAR01_NEW_ST_POS',
            trustedConnection: process.env.DB_USER ? false : true,
            user: process.env.DB_USER || '',
            password: process.env.DB_PASSWORD || '',
            port: 1433
        }
    };
}

function loadConfig() {
    try {
        const parsed = readJsonSafe(CONFIG_FILE, null);
        if (parsed && typeof parsed === 'object') {
            const defaults = getDefaultConfig();
            return {
                ...defaults,
                ...parsed,
                storeProfile: {
                    ...defaults.storeProfile,
                    ...(parsed.storeProfile || {})
                },
                operatingExpenses: {
                    ...defaults.operatingExpenses,
                    ...(parsed.operatingExpenses || {})
                },
                database: {
                    ...defaults.database,
                    ...(parsed.database || {})
                }
            };
        }
    } catch (err) {
        console.error('Error reading store_config.json, using defaults:', err.message);
    }
    return getDefaultConfig();
}

function saveConfig(newConfig) {
    try {
        const existing = loadConfig();
        const incoming = newConfig && typeof newConfig === 'object' ? newConfig : {};
        const merged = {
            ...existing,
            ...incoming,
            storeProfile: {
                ...(existing.storeProfile || {}),
                ...(incoming.storeProfile || {})
            },
            operatingExpenses: {
                ...(existing.operatingExpenses || {}),
                ...(incoming.operatingExpenses || {})
            },
            database: {
                ...(existing.database || {}),
                ...(incoming.database || {})
            },
            configured: true,
            lastUpdated: new Date().toISOString()
        };
        writeJsonAtomic(CONFIG_FILE, merged);
        return { success: true, config: getSanitizedConfig(merged) };
    } catch (err) {
        console.error('Error writing store_config.json:', err.message);
        return { success: false, error: err.message };
    }
}

function getSanitizedConfig(cfg = loadConfig()) {
    const safe = JSON.parse(JSON.stringify(cfg));
    if (safe.database && safe.database.password) {
        safe.database.hasPassword = true;
        safe.database.password = '********'; // Mask password for UI safety
    } else if (safe.database) {
        safe.database.hasPassword = false;
    }
    return safe;
}

module.exports = {
    PRESETS,
    loadConfig,
    saveConfig,
    getSanitizedConfig,
    getDefaultConfig
};
