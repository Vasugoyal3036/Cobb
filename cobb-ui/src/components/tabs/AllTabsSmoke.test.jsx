import React from 'react';
import { render } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';

import HoldDeskTab from './HoldDeskTab';
import LiveBillsTab from './LiveBillsTab';
import InventoryTab from './InventoryTab';
import AlterationsTab from './AlterationsTab';
import ExchangeTab from './ExchangeTab';
import GoodsInTransitTab from './GoodsInTransitTab';
import PocketKhataTab from './PocketKhataTab';
import ReorderTab from './ReorderTab';
import LoyaltyTab from './LoyaltyTab';
import RatingsTab from './RatingsTab';
import StaffLeaderboardTab from './StaffLeaderboardTab';
import DynamicBreakevenLedger from './DynamicBreakevenLedger';
import AutomationEngineTab from './AutomationEngineTab';
import CustomerInsightsTab from './CustomerInsightsTab';
import ProfileTab from './ProfileTab';
import WhatsappInboxTab from './WhatsappInboxTab';
import InventorySearchAgentTab from './InventorySearchAgentTab';

vi.mock('axios');

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({
    user: { username: 'vasu', name: 'Vasu', role: 'owner' },
    activeStore: 'STORE_NIGDHU_002',
    stores: [
      { id: 'DEMO_STORE_001', name: 'Cobb Pundri (Flagship)', shortName: 'Cobb Pundri', code: 'PUNDRI' },
      { id: 'STORE_NIGDHU_002', name: 'Cobb Nigdhu', shortName: 'Cobb Nigdhu', code: 'NIGDHU' }
    ],
    logout: vi.fn()
  }),
  DEFAULT_STORES: [
    { id: 'DEMO_STORE_001', name: 'Cobb Pundri (Flagship)', shortName: 'Cobb Pundri', code: 'PUNDRI' },
    { id: 'STORE_NIGDHU_002', name: 'Cobb Nigdhu', shortName: 'Cobb Nigdhu', code: 'NIGDHU' }
  ],
  ROLE_LABELS: { owner: { label: 'Owner', color: '' } }
}));

vi.mock('../../context/ToastContext', () => ({
  useToast: () => ({ addToast: vi.fn() })
}));

vi.mock('../../utils/firebase', () => ({
  db: {},
  hasConfig: true,
  authPromise: Promise.resolve()
}));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn(() => ({})),
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  orderBy: vi.fn(() => ({})),
  limit: vi.fn(() => ({})),
  getDoc: vi.fn().mockResolvedValue({ exists: () => false, data: () => ({}) }),
  getDocs: vi.fn().mockResolvedValue({ empty: true, docs: [], forEach: vi.fn() }),
  setDoc: vi.fn().mockResolvedValue(true),
  updateDoc: vi.fn().mockResolvedValue(true),
  deleteDoc: vi.fn().mockResolvedValue(true),
  onSnapshot: vi.fn(() => vi.fn())
}));

describe('All Dashboard Tabs Smoke Suite [Every Page Renders Cleanly]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    axios.get.mockResolvedValue({
      data: {
        success: true,
        items: [],
        bills: [],
        holds: [],
        alterations: [],
        ratings: [],
        parcels: [],
        leaderboard: [],
        suggestions: [],
        records: [],
        damages: [],
        groups: [],
        summary: {}
      }
    });
    axios.post.mockResolvedValue({ data: { success: true } });
  });

  const baseProps = {
    API_BASE: 'http://localhost:5000',
    activeStore: 'STORE_NIGDHU_002',
    darkMode: true,
    formatCurrency: (v) => `₹${Number(v || 0).toLocaleString('en-IN')}`
  };

  it('renders HoldDeskTab without crashing', () => {
    const { container } = render(<HoldDeskTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders LiveBillsTab without crashing', () => {
    const { container } = render(
      <LiveBillsTab {...baseProps} liveBills={[]} billItemsCache={{}} setBillItemsCache={vi.fn()} setLiveBills={vi.fn()} />
    );
    expect(container.firstChild).not.toBeNull();
  });

  it('renders InventoryTab without crashing', () => {
    const { container } = render(<InventoryTab {...baseProps} inventory={[]} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders AlterationsTab without crashing', () => {
    const { container } = render(<AlterationsTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders ExchangeTab without crashing', () => {
    const { container } = render(<ExchangeTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders GoodsInTransitTab without crashing', () => {
    const { container } = render(<GoodsInTransitTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders PocketKhataTab without crashing', () => {
    const { container } = render(<PocketKhataTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders ReorderTab without crashing', () => {
    const { container } = render(<ReorderTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders LoyaltyTab without crashing', () => {
    const { container } = render(<LoyaltyTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders RatingsTab without crashing', () => {
    const { container } = render(<RatingsTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders StaffLeaderboardTab without crashing', () => {
    const { container } = render(<StaffLeaderboardTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders DynamicBreakevenLedger without crashing', () => {
    const { container } = render(<DynamicBreakevenLedger {...baseProps} overviewStats={{}} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders AutomationEngineTab without crashing', () => {
    const { container } = render(
      <AutomationEngineTab {...baseProps} automationStatus={{}} isGatewayRunning={false} isGatewayReady={false} />
    );
    expect(container.firstChild).not.toBeNull();
  });

  it('renders CustomerInsightsTab without crashing', () => {
    const { container } = render(<CustomerInsightsTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders ProfileTab without crashing', () => {
    const { container } = render(<ProfileTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });

  it('renders WhatsappInboxTab for owner and restricts cashier', () => {
    const { container } = render(<WhatsappInboxTab {...baseProps} userRole="owner" />);
    expect(container.firstChild).not.toBeNull();

    const { getByText } = render(<WhatsappInboxTab {...baseProps} userRole="cashier" />);
    expect(getByText(/Owner & Manager Access Only/i)).toBeTruthy();
  });

  it('renders InventorySearchAgentTab without crashing', () => {
    const { container } = render(<InventorySearchAgentTab {...baseProps} />);
    expect(container.firstChild).not.toBeNull();
  });
});
