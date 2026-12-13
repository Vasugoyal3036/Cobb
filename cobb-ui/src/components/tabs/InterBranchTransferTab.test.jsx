import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import InterBranchTransferTab from './InterBranchTransferTab';

vi.mock('axios');
vi.mock('../../utils/firebase', () => ({
  db: {},
  authPromise: Promise.resolve()
}));
vi.mock('../../context/AuthContext', () => ({
  DEFAULT_STORES: [
    { id: 'STORE_NIGDHU_002', name: 'Cobb Nigdhu', shortName: 'Cobb Nigdhu', location: 'Opp Gurudwara, Nigdhu' },
    { id: 'DEMO_STORE_001', name: 'Cobb Pundri (Flagship)', shortName: 'Cobb Pundri', location: 'Fatehpur Road, Pundri' }
  ],
  useAuth: () => ({
    activeStore: 'STORE_NIGDHU_002',
    AVAILABLE_STORES: [
      { id: 'STORE_NIGDHU_002', name: 'Cobb Nigdhu', shortName: 'Cobb Nigdhu', location: 'Opp Gurudwara, Nigdhu' },
      { id: 'DEMO_STORE_001', name: 'Cobb Pundri (Flagship)', shortName: 'Cobb Pundri', location: 'Fatehpur Road, Pundri' }
    ]
  })
}));
vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, ...segments) => ({ path: segments.join('/') })),
  collection: vi.fn((_db, name) => ({ path: name })),
  query: vi.fn((col) => col),
  onSnapshot: vi.fn(),
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn()
}));

describe('InterBranchTransferTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    onSnapshot.mockImplementation((target, cb) => {
      if (target?.path === 'ibt_requests') {
        cb({ docs: [] });
      } else {
        cb({ exists: () => false, data: () => ({}) });
      }
      return () => {};
    });
    setDoc.mockResolvedValue();
    updateDoc.mockResolvedValue();
  });

  it('scans and adds an article as Brought from Pundri with auto-clear details', async () => {
    getDoc.mockImplementation(async (ref) => {
      if (ref.path.includes('DEMO_STORE_001') && ref.path.includes('inventory_master')) {
        return {
          exists: () => true,
          data: () => ({
            items: [{
              SKU: '0099112233',
              ArticleNo: 'BLZ-40',
              ItemName: 'Navy Formal Blazer',
              Color: 'Navy',
              Size: '40',
              MRP: 5999,
              Stock: 3
            }]
          })
        };
      }
      return { exists: () => true, data: () => ({ items: [] }) };
    });

    render(<InterBranchTransferTab API_BASE="http://localhost:5000" darkMode={true} activeStore="STORE_NIGDHU_002" />);

    const scanInput = screen.getByPlaceholderText(/Scan barcode \(Cobb Pundri → Cobb Nigdhu\)/i);
    fireEvent.change(scanInput, { target: { value: '0099112233' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Article/i }));

    await waitFor(() => {
      expect(setDoc).toHaveBeenCalledWith(
        expect.objectContaining({ path: expect.stringMatching(/^ibt_requests\/BR-/) }),
        expect.objectContaining({
          entryType: 'brought_stock',
          from: 'DEMO_STORE_001',
          to: 'STORE_NIGDHU_002',
          status: 'active_brought',
          barcode: '0099112233',
          article: 'Navy Formal Blazer',
          size: '40'
        })
      );
    });
  });

  it('automatically marks brought item as billed when source branch sales_live bills that barcode', async () => {
    const addedAt = Date.now() - 60000;
    onSnapshot.mockImplementation((target, cb) => {
      if (target?.path === 'ibt_requests') {
        cb({
          docs: [{
            id: 'BR-55555',
            data: () => ({
              entryType: 'brought_stock',
              article: 'Navy Formal Blazer',
              barcode: '0099112233',
              size: '40',
              from: 'DEMO_STORE_001',
              to: 'STORE_NIGDHU_002',
              status: 'active_brought',
              timestamp: addedAt
            })
          }]
        });
      } else if (target?.path?.includes('DEMO_STORE_001/data/sales_live')) {
        cb({
          exists: () => true,
          data: () => ({
            items: [{
              BillId: 'B999',
              BillNumber: 'PUN-909',
              BillTime: new Date().toISOString(),
              Cancelled: 0,
              Items: [{ Barcode: '0099112233', Quantity: 1 }]
            }]
          })
        });
      } else {
        cb({ exists: () => false, data: () => ({}) });
      }
      return () => {};
    });

    render(<InterBranchTransferTab API_BASE="" darkMode={true} activeStore="STORE_NIGDHU_002" />);

    await waitFor(() => {
      expect(updateDoc).toHaveBeenCalledWith(
        expect.objectContaining({ path: 'ibt_requests/BR-55555' }),
        expect.objectContaining({
          status: 'billed',
          autoCleared: true,
          billedInBillNo: 'PUN-909',
          billedBranch: 'DEMO_STORE_001'
        })
      );
    });
  });

  it('searches sister branch inventory & inventory_master in Live Lookup and requests a variant', async () => {
    getDoc.mockImplementation(async (ref) => {
      if (ref.path.includes('inventory_master')) {
        return {
          exists: () => true,
          data: () => ({
            items: [{
              SKU: '0099112233',
              ArticleNo: 'BLZ-40',
              ItemName: 'Navy Formal Blazer',
              Color: 'Navy',
              Size: '40',
              MRP: 5999,
              Stock: 3
            }]
          })
        };
      }
      return { exists: () => true, data: () => ({ items: [] }) };
    });

    render(<InterBranchTransferTab API_BASE="http://localhost:5000" darkMode={true} activeStore="STORE_NIGDHU_002" />);

    fireEvent.click(screen.getByRole('button', { name: /Live Lookup/i }));
    const searchInput = screen.getByPlaceholderText(/Scan Barcode, Article No/i);
    fireEvent.change(searchInput, { target: { value: 'BLZ-40' } });
    fireEvent.click(screen.getByRole('button', { name: /Find Stock/i }));

    await waitFor(() => {
      expect(screen.getByText('Navy Formal Blazer')).toBeDefined();
      expect(screen.getByText('3 Units Available')).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: /Request/i }));

    await waitFor(() => {
      expect(setDoc).toHaveBeenCalledWith(
        expect.objectContaining({ path: expect.stringMatching(/^ibt_requests\/TR-/) }),
        expect.objectContaining({
          from: 'DEMO_STORE_001',
          to: 'STORE_NIGDHU_002',
          status: 'requested',
          barcode: '0099112233',
          size: '40',
          qty: 1
        })
      );
    });
  });

  it('opens Multi-Item Gate Pass modal, scans an item, and dispatches Gate Pass', async () => {
    axios.get.mockResolvedValue({
      data: {
        success: true,
        variants: [{
          barcode: '0044556677',
          articleNo: 'CSH-101',
          itemName: 'Cobb Denim Shirt',
          color: 'Indigo',
          size: 'L',
          mrp: 2499
        }]
      }
    });

    render(<InterBranchTransferTab API_BASE="http://localhost:5000" darkMode={true} activeStore="STORE_NIGDHU_002" />);

    fireEvent.click(screen.getByRole('button', { name: /Multi-Item Gate Pass/i }));

    const gpInput = screen.getByPlaceholderText(/Scan barcode or article no from this store/i);
    fireEvent.change(gpInput, { target: { value: '0044556677' } });
    fireEvent.click(screen.getByRole('button', { name: /Add Item/i }));

    await waitFor(() => {
      expect(screen.getByText('Cobb Denim Shirt')).toBeDefined();
    });

    fireEvent.click(screen.getByRole('button', { name: /Dispatch Gate Pass/i }));

    await waitFor(() => {
      expect(setDoc).toHaveBeenCalledWith(
        expect.objectContaining({ path: expect.stringMatching(/^ibt_requests\/GP-/) }),
        expect.objectContaining({
          from: 'STORE_NIGDHU_002',
          to: 'DEMO_STORE_001',
          status: 'dispatched',
          totalQty: 1
        })
      );
    });
  });
});
