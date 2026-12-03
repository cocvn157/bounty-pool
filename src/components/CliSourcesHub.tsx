import React, { useState } from 'react';
import { Copy, Check, Download, Terminal, Code2 } from 'lucide-react';
import {
  GNO_NETWORK_PRESETS,
  BUILDER_KEY_NAME,
  BUILDER_ADDRESS,
  buildGnokeyCommands,
  type GnoNetworkKey,
} from '../engine/gnokeyCli';
import { GNO_SOURCE_FILES } from '../engine/gnoSources';
import type { BountyPoolRealm } from '../engine/bountyPoolRealm';

interface CliSourcesHubProps {
  realm: BountyPoolRealm;
  selectedBountyId: number;
}

export const CliSourcesHub: React.FC<CliSourcesHubProps> = ({
  realm,
  selectedBountyId,
}) => {
  const [network, setNetwork] = useState<GnoNetworkKey>('onyx-1');
  const [copiedId, setCopiedId] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<string>('bountypool.gno');

  const bounty = realm.listBounties().find((b) => b.id === selectedBountyId) ?? realm.listBounties()[0];
  const activeSlot =
    bounty?.slots.find((s) => s.status === 'SUBMITTED' || s.status === 'CLAIMED' || s.status === 'OPEN') ??
    bounty?.slots[0];

  const cmds = buildGnokeyCommands(
    network,
    BUILDER_KEY_NAME,
    bounty?.id ?? 1,
    activeSlot?.index ?? 1,
    activeSlot?.workHashHex || '6b2f90d4a8c17e30a452d3c8e7f1a9b0c2d4e6f80123456789abcdef01234567',
    bounty?.totalRewardUgnot ?? 900000,
    bounty?.claimBondUgnot ?? 50000,
  );

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1600);
    } catch {
      setCopiedId(id);
    }
  };

  const downloadProof = () => {
    const payload = {
      protocol: 'BountyPool',
      realmPath: GNO_NETWORK_PRESETS[network].pkgPath,
      builderAddress: BUILDER_ADDRESS,
      stats: realm.getStats(),
      bounties: realm.listBounties(),
      audits: realm.listAudits(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bountypool-audit-proof-${network}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const cmdList = [
    { id: 'addpkg', label: '1. Deploy Realm (gnokey maketx addpkg)', cmd: cmds.addpkgPs },
    { id: 'post', label: '2. PostBounty (Fund Multi-Slot Pool + Quorum)', cmd: cmds.postBountyPs },
    { id: 'claim', label: '3. ClaimBounty (Lock Anti-Spam Claim Bond)', cmd: cmds.claimBountyPs },
    { id: 'submit', label: '4. SubmitWork (SHA-256 Deliverable Hash)', cmd: cmds.submitWorkPs },
    { id: 'vote', label: '5. VoteReview (Appointed Reviewer Quorum)', cmd: cmds.voteReviewPs },
    { id: 'expire', label: '6. ExpireStaleClaim (Slash Stale Hunter Bond & Reopen)', cmd: cmds.expireStaleClaimPs },
    { id: 'reclaim', label: '7. ReclaimExpired (Sponsor Reclaim Open Slots)', cmd: cmds.reclaimExpiredPs },
    { id: 'payout', label: '8. ClaimPayout (CEI Pull Withdrawal)', cmd: cmds.claimPayoutPs },
    { id: 'qrender', label: '9. Query gnoweb Render & GetBountyJSON', cmd: `${cmds.qrenderPs}\n${cmds.qevalJsonPs}\n${cmds.qevalStatsPs}` },
  ];

  const activeSource = GNO_SOURCE_FILES.find((f) => f.filename === selectedFile) ?? GNO_SOURCE_FILES[0];

  return (
    <div className="two-col-asymmetric">
      <div className="panel stack-md">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="panel-title">PowerShell gnokey CLI commands</h2>
            <p className="panel-subtitle">
              Builder key <span className="mono">{BUILDER_KEY_NAME}</span> · <span className="mono">{BUILDER_ADDRESS}</span>
            </p>
          </div>
          <div className="row-wrap">
            <select
              aria-label="Target Gno network"
              className="select"
              style={{ width: 'auto' }}
              value={network}
              onChange={(e) => setNetwork(e.target.value as GnoNetworkKey)}
            >
              {Object.values(GNO_NETWORK_PRESETS).map((preset) => (
                <option key={preset.key} value={preset.key}>
                  {preset.label}
                </option>
              ))}
            </select>
            <button type="button" className="btn btn-sm" onClick={downloadProof}>
              <Download size={14} strokeWidth={1.5} />
              Export audit JSON
            </button>
          </div>
        </div>

        <div className="stack-sm">
          {cmdList.map((item) => (
            <div
              key={item.id}
              style={{
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: 12,
                backgroundColor: 'var(--surface-raised)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <span style={{ fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Terminal size={13} strokeWidth={1.5} />
                  {item.label}
                </span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => copyText(item.id, item.cmd)}
                >
                  {copiedId === item.id ? (
                    <>
                      <Check size={13} strokeWidth={1.5} />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy size={13} strokeWidth={1.5} />
                      Copy
                    </>
                  )}
                </button>
              </div>
              <pre className="code-block">{item.cmd}</pre>
            </div>
          ))}
        </div>
      </div>

      <div className="panel stack-md">
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="panel-title">Gno v0.9 realm source inspector</h2>
            <p className="panel-subtitle">{activeSource.role}</p>
          </div>
          <Code2 size={16} strokeWidth={1.5} color="var(--text-muted)" />
        </div>

        <div className="row-wrap">
          {GNO_SOURCE_FILES.map((file) => (
            <button
              key={file.filename}
              type="button"
              className={`btn btn-sm ${selectedFile === file.filename ? 'btn-primary' : ''}`}
              onClick={() => setSelectedFile(file.filename)}
            >
              {file.filename}
            </button>
          ))}
        </div>

        <div className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {activeSource.path}
        </div>
        <pre className="code-block" style={{ maxHeight: 620, overflowY: 'auto' }}>
          {activeSource.content}
        </pre>
      </div>
    </div>
  );
};
