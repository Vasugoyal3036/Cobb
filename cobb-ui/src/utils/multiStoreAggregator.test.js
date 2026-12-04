import { describe, it, expect } from 'vitest';
import {
  mergeOverviewPayloads,
  mergeLiveBillsByStore,
  mergeHourlySalesByStore,
  mergeDailySalesByStore,
  computeRebalanceOpportunities,
} from './multiStoreAggregator';
import { PUNDRI_STORE_ID, NIGDHU_STORE_ID } from './storeTarget';

describe('multiStoreAggregator', () => {
  it('sums overview metrics and recomputes combined AOV', () => {
    const merged = mergeOverviewPayloads([
      {
        storeId: PUNDRI_STORE_ID,
        today: { TotalSales: 40000, BillCount: 20, CashAmount: 15000, UPIAmount: 25000 },
        yesterday: { TotalSales: 30000, BillCount: 15 },
      },
      {
        storeId: NIGDHU_STORE_ID,
        today: { TotalSales: 20000, BillCount: 10, CashAmount: 10000, UPIAmount: 10000 },
        yesterday: { TotalSales: 10000, BillCount: 5 },
      },
    ]);

    expect(merged.today.TotalSales).toBe(60000);
    expect(merged.today.BillCount).toBe(30);
    expect(merged.today.CashAmount).toBe(25000);
    expect(merged.today.UPIAmount).toBe(35000);
    expect(merged.today.AverageOrderValue).toBe(2000);
    expect(merged.yesterday.TotalSales).toBe(40000);
  });

  it('merges live bills sorted newest-first and tagged by branch', () => {
    const bills = mergeLiveBillsByStore([
      {
        storeId: PUNDRI_STORE_ID,
        data: [{ BillId: 'P1', BillNumber: 'P-100', BillTime: '2026-12-04T10:00:00Z' }],
      },
      {
        storeId: NIGDHU_STORE_ID,
        data: [{ BillId: 'N1', BillNumber: 'N-200', BillTime: '2026-12-04T11:30:00Z' }],
      },
    ]);

    expect(bills.map((b) => b.BillNumber)).toEqual(['N-200', 'P-100']);
    expect(bills[0].storeShortName).toBe('Cobb Nigdhu');
    expect(bills[1].storeShortName).toBe('Cobb Pundri');
  });

  it('merges hourly and daily series across branches', () => {
    const hourly = mergeHourlySalesByStore([
      { storeId: PUNDRI_STORE_ID, data: [{ SaleHour: 14, TotalRevenue: 8000, TotalBills: 4, TotalUnits: 7 }] },
      { storeId: NIGDHU_STORE_ID, data: [{ SaleHour: 14, TotalRevenue: 4500, TotalBills: 3, TotalUnits: 4 }] },
    ]);
    expect(hourly).toEqual([{ SaleHour: 14, TotalRevenue: 12500, TotalBills: 7, TotalUnits: 11 }]);

    const daily = mergeDailySalesByStore([
      { storeId: PUNDRI_STORE_ID, data: [{ SaleDate: '2026-12-04', TotalSales: 30000, BillCount: 12 }] },
      { storeId: NIGDHU_STORE_ID, data: [{ SaleDate: '2026-12-04', TotalSales: 18000, BillCount: 8 }] },
    ]);
    expect(daily[0].TotalSales).toBe(48000);
    expect(daily[0].BillCount).toBe(20);
  });

  it('computes real inventory rebalance recommendations in both directions without mocks', () => {
    const pundriInv = [
      { ArticleNo: 'ART-101', ItemName: 'Linen Shirt', Color: 'White', Size: '40', StockQty: 10, SKU: 'BC101', MRP: 2499 },
      { ArticleNo: 'ART-202', ItemName: 'Chinos', Color: 'Khaki', Size: '32', StockQty: 0, SKU: 'BC202' },
    ];
    const nigdhuInv = [
      { ArticleNo: 'ART-202', ItemName: 'Chinos', Color: 'Khaki', Size: '32', StockQty: 7, SKU: 'BC202', MRP: 2299 },
    ];

    const recs = computeRebalanceOpportunities(pundriInv, nigdhuInv);
    expect(recs.length).toBe(2);
    expect(recs[0].article).toBe('ART-101');
    expect(recs[0].from).toBe(PUNDRI_STORE_ID);
    expect(recs[0].to).toBe(NIGDHU_STORE_ID);
    expect(recs[1].article).toBe('ART-202');
    expect(recs[1].from).toBe(NIGDHU_STORE_ID);
    expect(recs[1].to).toBe(PUNDRI_STORE_ID);
  });
});
