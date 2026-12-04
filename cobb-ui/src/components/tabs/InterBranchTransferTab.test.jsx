import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import InterBranchTransferTab from './InterBranchTransferTab';
import { PUNDRI_STORE_ID, NIGDHU_STORE_ID } from '../../utils/storeTarget';

const mockSetDoc = vi.fn();
const mockUpdateDoc = vi.fn();
const mockGetDoc = vi.fn();
const mockOnSnapshot = vi.fn();

vi.mock('../../utils/firebase', () => ({
  db: { __mock: true },
}));

vi.mock('../../context/AuthContext', () => ({
  AVAILABLE_STORES: [
    { id: 'DEMO_STORE_001', name: 'Cobb Pundri', shortName: 'Cobb Pundri' },
    { id: 'STORE_NIGDHU_002', name: 'Cobb Nigdhu', shortName: 'Cobb Nigdhu' },
    { id: 'ALL', name: 'All Stores', shortName: 'All Outlets' },
  ],
}));

vi.mock('firebase/firestore', () => ({
  doc: (...args) => ({ path: args.slice(1).join('/') }),
  collection: (_db, name) => ({ path: name }),
  query: (q) => q,
  getDoc: (...args) => mockGetDoc(...args),
  setDoc: (...args) => mockSetDoc(...args),
  updateDoc: (...args) => mockUpdateDoc(...args),
  onSnapshot: (...args) => mockOnSnapshot(...args),
}));

describe('InterBranchTransferTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockOnSnapshot.mockImplementation((_q, cb) => {
      cb({ docs: [] });
      return () => {};
    });
    mockSetDoc.mockResolvedValue(undefined);
    mockUpdateDoc.mockResolvedValue(undefined);
  });

  it('finds cross-store size stock and creates a size-specific IBT Gate Pass request', async () => {
    mockGetDoc.mockImplementation(async (ref) => {
      if (ref.path === `stores/${PUNDRI_STORE_ID}/data/inventory`) {
        return {
          exists: () => true,
          data: () => ({
            items: [{ SKU: 'BC040', ArticleNo: 'FSRE4214', ItemName: 'Formal Shirt', Color: 'White', Size: '40', StockQty: 8, MRP: 2499 }],
          }),
        };
      }
      if (ref.path === `stores/${NIGDHU_STORE_ID}/data/inventory`) {
        return {
          exists: () => true,
          data: () => ({
            items: [{ SKU: 'BC040', ArticleNo: 'FSRE4214', ItemName: 'Formal Shirt', Color: 'White', Size: '40', StockQty: 0, MRP: 2499 }],
          }),
        };
      }
      return { exists: () => false, data: () => ({}) };
    });

    render(<InterBranchTransferTab darkMode={true} activeStore={NIGDHU_STORE_ID} />);

    const input = screen.getByPlaceholderText(/Scan Barcode or Type Article/i);
    fireEvent.change(input, { target: { value: 'FSRE4214' } });
    fireEvent.click(screen.getByRole('button', { name: /Find Stock/i }));

    await waitFor(() => {
      expect(screen.getByText('FSRE4214')).toBeDefined();
    });

    fireEvent.click(screen.getByLabelText('Increase quantity'));
    fireEvent.click(screen.getByRole('button', { name: /Request Size 40/i }));

    await waitFor(() => {
      expect(mockSetDoc).toHaveBeenCalledTimes(1);
    });

    const savedPayload = mockSetDoc.mock.calls[0][1];
    expect(savedPayload).toMatchObject({
      article: 'FSRE4214',
      barcode: 'BC040',
      size: '40',
      qty: 2,
      from: PUNDRI_STORE_ID,
      to: NIGDHU_STORE_ID,
      status: 'requested',
    });
  });
});
