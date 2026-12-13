import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import HeadquartersPage from './HeadquartersPage';
import { getDoc, onSnapshot } from 'firebase/firestore';

vi.mock('../utils/firebase', () => ({
  db: {},
  authPromise: Promise.resolve()
}));

const TODAY_ISO = new Date().toISOString();

const MOCK_DOCS = {
  'stores/DEMO_STORE_001': { status: 'online', currentRevenue: 52000, walkins: 18 },
  'stores/DEMO_STORE_001/data/sales_overview': {
    today: { TotalSales: 52000, BillCount: 18, CashAmount: 22000, UPIAmount: 25000, CardAmount: 5000 },
    yesterday: { TotalSales: 40000, BillCount: 15 },
    thisMonth: { TotalSales: 650000, BillCount: 210 }
  },
  'stores/DEMO_STORE_001/data/store_config': {
    operatingExpenses: { dailyTargetSales: 100000 }
  },
  'stores/DEMO_STORE_001/data/expenses_today': {
    summary: { totalAmount: 850 }
  },
  'stores/DEMO_STORE_001/data/pending-tags': {
    items: [{ id: '1', isBilled: false }, { id: '2', isBilled: true }]
  },
  'stores/DEMO_STORE_001/data/staff_leaderboard': {
    items: [{ Salesperson: 'Ravi', TotalSales: 28000 }]
  },
  'stores/DEMO_STORE_001/data/analytics_hourly': {
    items: [{ SaleHour: 17, TotalBills: 6, TotalRevenue: 19500 }]
  },
  'stores/DEMO_STORE_001/data/sales_daily-month': {
    items: [{ SaleDate: TODAY_ISO, TotalSales: 52000 }]
  },
  'stores/DEMO_STORE_001/data/sales_live': {
    items: [
      { BillId: 'P1', BillNumber: 'PUN-101', CustomerName: 'Anil', Amount: 4500, UpiAmount: 4500, Salesperson: 'Ravi', BillTime: TODAY_ISO }
    ]
  },
  'stores/STORE_NIGDHU_002': { status: 'online', currentRevenue: 31000, walkins: 11 },
  'stores/STORE_NIGDHU_002/data/sales_overview': {
    today: { TotalSales: 31000, BillCount: 11, CashAmount: 14000, UPIAmount: 17000, CardAmount: 0 },
    yesterday: { TotalSales: 25000, BillCount: 9 },
    thisMonth: { TotalSales: 340000, BillCount: 120 }
  },
  'stores/STORE_NIGDHU_002/data/sales_cancelled': {
    items: [{ BillId: 'C1', BillNumber: 'VOID-07', CustomerName: 'Mohit', Amount: 2499, BillTime: TODAY_ISO }]
  },
  'stores/STORE_NIGDHU_002/data/sales_live': {
    items: [
      { BillId: 'N1', BillNumber: 'TSTS-089', CustomerName: 'Sandeep', Amount: 2800, CashAmount: 2800, Salesperson: 'Vikas', BillTime: TODAY_ISO }
    ]
  }
};

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, ...segments) => ({ path: segments.join('/') })),
  getDoc: vi.fn((ref) => {
    const data = MOCK_DOCS[ref?.path];
    return Promise.resolve({
      exists: () => Boolean(data),
      data: () => data
    });
  }),
  onSnapshot: vi.fn(() => vi.fn()),
  collection: vi.fn((_db, name) => ({ path: name })),
  query: vi.fn((col) => col),
  orderBy: vi.fn(),
  limit: vi.fn()
}));

describe('HeadquartersPage [Multi-Branch Brief]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getDoc.mockImplementation((ref) => {
      const data = MOCK_DOCS[ref?.path];
      return Promise.resolve({
        exists: () => Boolean(data),
        data: () => data
      });
    });
    onSnapshot.mockReturnValue(vi.fn());
  });

  it('displays combined totals, 7-day trend, peak rush, and real side-by-side Pundri & Nigdhu brief metrics', async () => {
    render(<HeadquartersPage />);

    await waitFor(() => {
      expect(screen.getByText('₹83,000')).toBeDefined();
      expect(screen.getByText(/29 Bills today/i)).toBeDefined();
      expect(screen.getByText('Cobb Pundri')).toBeDefined();
      expect(screen.getByText('Cobb Nigdhu')).toBeDefined();
      expect(screen.getByText('₹52,000')).toBeDefined();
      expect(screen.getByText('₹31,000')).toBeDefined();
      expect(screen.getByText('₹9,90,000')).toBeDefined();
      expect(screen.getByText(/7-Day Branch Sales Trend/i)).toBeDefined();
      expect(screen.getAllByText(/5 PM/i).length).toBeGreaterThan(0);
      expect(screen.getByText(/Void\/Cancelled bill/i)).toBeDefined();
    });

    // Latest bills merged and filterable by branch
    expect(screen.getByText('Sandeep')).toBeDefined();
    expect(screen.getByText('Anil')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /Nigdhu Only/i }));
    expect(screen.getByText('Sandeep')).toBeDefined();
    expect(screen.queryByText('Anil')).toBeNull();
  });

  it('handles missing branch documents cleanly without fake estimates', async () => {
    getDoc.mockResolvedValue({ exists: () => false, data: () => null });

    render(<HeadquartersPage />);

    await waitFor(() => {
      expect(screen.getByText(/No live bills match the current filter/i)).toBeDefined();
    });
    expect(screen.getAllByText('₹0').length).toBeGreaterThan(0);
  });
});
