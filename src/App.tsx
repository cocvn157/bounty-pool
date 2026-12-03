import React, { useMemo, useState } from 'react';
import {
  Shield,
  Layers,
  FileText,
  ShieldCheck,
  Terminal,
  RotateCcw,
} from 'lucide-react';
import { createSeededBountyPoolRealm } from './engine/bountyPoolRealm';
import { BountyWorkbench } from './components/BountyWorkbench';
import { RenderExplorer } from './components/RenderExplorer';
import { SafetyLab } from './components/SafetyLab';
import { CliSourcesHub } from './components/CliSourcesHub';

type TabKey = 'workbench' | 'render' | 'safety' | 'cli';

export const App: React.FC = () => {
  const [realm, setRealm] = useState(() => createSeededBountyPoolRealm());
  const [revision, setRevision] = useState(0);
  const [activeTab, setActiveTab] = useState<TabKey>('workbench');
  const [selectedBountyId, setSelectedBountyId] = useState<number>(1);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const stats = useMemo(() => {
    void revision;
    return realm.getStats();
  }, [realm, revision]);

  const handleMutate = () => setRevision((r) => r + 1);

  const handleReset = () => {
    const fresh = createSeededBountyPoolRealm();
    setRealm(fresh);
    setSelectedBountyId(1);
    setRevision((r) => r + 1);
    setNotice({
      type: 'success',
      text: 'Reset ledger to seeded onyx-1 bounties (#1 In Review & Active Lock, #2 Reopened After Slash, #3 Completed).',
    });
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              <Shield size={17} strokeWidth={1.5} />
            </div>
            <div>
              <h1 className="brand-title">BountyPool</h1>
              <p className="brand-subtitle">
                Permissionless Task &amp; Bug Bounty Escrow · Claim Bond &amp; Reviewer Quorum · Gno.land v0.9
              </p>
            </div>
          </div>

          <div className="topbar-meta">
            <span className="meta-chip mono">
              <span className="status-dot" />
              {stats.chainId} · #{stats.blockHeight.toLocaleString('en-US')}
            </span>
            <span className="meta-chip mono">
              gno.land/r/g1fhl5...wdf4/bountypool
            </span>
            <button type="button" className="btn btn-sm" onClick={handleReset}>
              <RotateCcw size={13} strokeWidth={1.5} />
              Reset seed
            </button>
          </div>
        </div>
      </header>

      <main className="main-container">
        <section className="stats-grid" aria-label="BountyPool conservation ledger">
          <div className="stat-card">
            <span className="stat-label">Total deposited escrow</span>
            <span className="stat-value mono">
              {stats.totalDepositedUgnot.toLocaleString('en-US')} ugnot
            </span>
            <span className="stat-meta tabular">
              {stats.bountyCount} active and settled bounties
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Locked rewards &amp; claim bonds</span>
            <span className="stat-value mono">
              {stats.totalLockedUgnot.toLocaleString('en-US')} ugnot
            </span>
            <span className="stat-meta">
              {stats.totalClaimableUgnot.toLocaleString('en-US')} ugnot ready to claim
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Claimed pull payouts</span>
            <span className="stat-value mono">
              {stats.totalClaimedUgnot.toLocaleString('en-US')} ugnot
            </span>
            <span className="stat-meta">Checks-Effects-Interactions CEI</span>
          </div>
          <div className="stat-card">
            <span className="stat-label">Slashed reserve / gross</span>
            <span className="stat-value mono">
              {stats.totalSlashedUgnot.toLocaleString('en-US')} / {stats.totalSlashedBondGrossUgnot.toLocaleString('en-US')}
            </span>
            <span className="stat-meta mono">
              Head {stats.latestAuditDigest.slice(0, 10)}...
            </span>
          </div>
        </section>

        <nav className="nav-bar" aria-label="Workbench navigation">
          <div className="tab-list" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'workbench'}
              className={`tab-btn ${activeTab === 'workbench' ? 'active' : ''}`}
              onClick={() => setActiveTab('workbench')}
            >
              <Layers size={15} strokeWidth={1.5} />
              Bounty Workbench
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'render'}
              className={`tab-btn ${activeTab === 'render' ? 'active' : ''}`}
              onClick={() => setActiveTab('render')}
            >
              <FileText size={15} strokeWidth={1.5} />
              gnoweb Render()
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'safety'}
              className={`tab-btn ${activeTab === 'safety' ? 'active' : ''}`}
              onClick={() => setActiveTab('safety')}
            >
              <ShieldCheck size={15} strokeWidth={1.5} />
              Safety Lab
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'cli'}
              className={`tab-btn ${activeTab === 'cli' ? 'active' : ''}`}
              onClick={() => setActiveTab('cli')}
            >
              <Terminal size={15} strokeWidth={1.5} />
              gnokey CLI &amp; Sources
            </button>
          </div>
        </nav>

        {notice && (
          <div className={`notice-bar ${notice.type}`} role="status">
            <span>{notice.text}</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setNotice(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'workbench' && (
          <BountyWorkbench
            realm={realm}
            selectedBountyId={selectedBountyId}
            onSelectBounty={setSelectedBountyId}
            onMutate={handleMutate}
            onFeedback={(type, text) => setNotice({ type, text })}
          />
        )}

        {activeTab === 'render' && (
          <RenderExplorer realm={realm} selectedBountyId={selectedBountyId} />
        )}

        {activeTab === 'safety' && <SafetyLab />}

        {activeTab === 'cli' && (
          <CliSourcesHub realm={realm} selectedBountyId={selectedBountyId} />
        )}
      </main>
    </div>
  );
};

export default App;
