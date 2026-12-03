import React from 'react';
import type { Bounty, SlotStatus } from '../engine/bountyPoolRealm';

interface SlotDiagramProps {
  bounty: Bounty;
  blockHeight: number;
  selectedSlotIdx: number;
  onSelectSlot: (idx: number) => void;
}

const SLOT_STYLE: Record<
  SlotStatus,
  { fill: string; stroke: string; text: string; label: string }
> = {
  OPEN: {
    fill: '#eceff4',
    stroke: '#b6c0d0',
    text: '#3f4b61',
    label: 'Open to claim',
  },
  CLAIMED: {
    fill: '#fbf2ea',
    stroke: '#9a4d12',
    text: '#9a4d12',
    label: 'Claim bond locked',
  },
  SUBMITTED: {
    fill: '#ebf0fa',
    stroke: '#1e3a8a',
    text: '#1e3a8a',
    label: 'Reviewer quorum',
  },
  APPROVED: {
    fill: '#eaf5ee',
    stroke: '#166534',
    text: '#166534',
    label: 'Approved & paid',
  },
  RECLAIMED: {
    fill: '#edf1f5',
    stroke: '#334155',
    text: '#334155',
    label: 'Reclaimed',
  },
};

export const SlotDiagram: React.FC<SlotDiagramProps> = ({
  bounty,
  blockHeight,
  selectedSlotIdx,
  onSelectSlot,
}) => {
  const dep = Math.max(1, bounty.depositedUgnot);
  const lockedPct = (bounty.lockedUgnot / dep) * 100;
  const claimablePct = (bounty.claimableUgnot / dep) * 100;
  const claimedPct = (bounty.claimedUgnot / dep) * 100;
  const slashedPct = (bounty.slashedUgnot / dep) * 100;

  const count = bounty.slots.length;
  const viewWidth = Math.max(660, count * 190 + 40);
  const cardWidth = Math.floor((viewWidth - 40 - (count - 1) * 20) / count);
  const bountyBlocksLeft = Math.max(0, bounty.expiresAtBlk - blockHeight);

  return (
    <div className="stack-md">
      <div
        style={{
          border: '1px solid var(--border)',
          borderRadius: 12,
          backgroundColor: 'var(--surface-raised)',
          padding: 16,
          overflowX: 'auto',
        }}
      >
        <div
          className="row-wrap"
          style={{ justifyContent: 'space-between', marginBottom: 12 }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
            Bounty slot &amp; claim-bond state machine
          </span>
          <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Chain #{blockHeight.toLocaleString('en-US')} · Bond{' '}
            {bounty.claimBondUgnot.toLocaleString('en-US')} ugnot · Claim TTL{' '}
            {bounty.claimTTLBlocks} blk · Bounty TTL{' '}
            {bountyBlocksLeft > 0 ? `${bountyBlocksLeft} blk left` : 'Expired'}
          </span>
        </div>

        <svg
          viewBox={`0 0 ${viewWidth} 148`}
          width="100%"
          height="148"
          role="img"
          aria-label="Bounty slot and claim-bond state machine diagram"
          style={{ display: 'block', minWidth: 520 }}
        >
          {bounty.slots.map((s, i) => {
            const x = 20 + i * (cardWidth + 20);
            const y = 14;
            const h = 118;
            const st = SLOT_STYLE[s.status];
            const isSelected = s.index === selectedSlotIdx;
            const ttlRemaining =
              s.status === 'CLAIMED' ? Math.max(0, s.claimDeadlineBlk - blockHeight) : 0;

            return (
              <g key={s.index}>
                {i < count - 1 && (
                  <line
                    x1={x + cardWidth}
                    y1={y + h / 2}
                    x2={x + cardWidth + 20}
                    y2={y + h / 2}
                    stroke="#9aa5b8"
                    strokeWidth={1.5}
                    strokeDasharray="3 3"
                  />
                )}
                <g onClick={() => onSelectSlot(s.index)} style={{ cursor: 'pointer' }}>
                  <rect
                    x={x}
                    y={y}
                    width={cardWidth}
                    height={h}
                    rx={10}
                    fill={st.fill}
                    stroke={isSelected ? '#1e3a8a' : st.stroke}
                    strokeWidth={isSelected ? 2.2 : 1.2}
                  />
                  <text
                    x={x + 12}
                    y={y + 22}
                    fontSize="11"
                    fontWeight="600"
                    fill={st.text}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    Slot #{s.index} · {s.status}
                  </text>
                  <text
                    x={x + 12}
                    y={y + 48}
                    fontSize="14"
                    fontWeight="600"
                    fill="#131a28"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {s.rewardUgnot.toLocaleString('en-US')} ugnot
                  </text>
                  <text
                    x={x + 12}
                    y={y + 70}
                    fontSize="11"
                    fill="#3f4b61"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {s.hunter
                      ? `Hunter ${s.hunter.slice(0, 8)}...`
                      : s.slashCount > 0
                        ? `Reopened (${s.slashCount} slash)`
                        : 'Unclaimed slot'}
                  </text>
                  <text
                    x={x + 12}
                    y={y + 92}
                    fontSize="11"
                    fill={st.text}
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {s.status === 'CLAIMED'
                      ? ttlRemaining > 0
                        ? `${ttlRemaining} blk to submit`
                        : 'Claim TTL expired'
                      : s.status === 'SUBMITTED'
                        ? `Quorum ${s.approveVotes}A / ${s.rejectVotes}R (need ${bounty.quorumThreshold})`
                        : st.label}
                  </text>
                  {s.status === 'CLAIMED' && (
                    <>
                      <rect
                        x={x + 12}
                        y={y + 102}
                        width={Math.max(40, cardWidth - 24)}
                        height={5}
                        rx={2.5}
                        fill="rgba(154, 77, 18, 0.16)"
                      />
                      <rect
                        x={x + 12}
                        y={y + 102}
                        width={Math.max(
                          6,
                          Math.floor(
                            (Math.max(40, cardWidth - 24) *
                              Math.min(bounty.claimTTLBlocks, ttlRemaining)) /
                              Math.max(1, bounty.claimTTLBlocks),
                          ),
                        )}
                        height={5}
                        rx={2.5}
                        fill={ttlRemaining > 0 ? '#9a4d12' : '#9e2a2b'}
                      />
                    </>
                  )}
                </g>
              </g>
            );
          })}
        </svg>
      </div>

      <div
        style={{
          border: '1px solid var(--border)',
          borderRadius: 12,
          backgroundColor: 'var(--surface)',
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>
            Strict pool conservation
          </span>
          <span className="mono" style={{ fontSize: 12, color: 'var(--accent)' }}>
            {bounty.lockedUgnot.toLocaleString('en-US')} +{' '}
            {bounty.claimableUgnot.toLocaleString('en-US')} +{' '}
            {bounty.claimedUgnot.toLocaleString('en-US')} +{' '}
            {bounty.slashedUgnot.toLocaleString('en-US')} =={' '}
            {bounty.depositedUgnot.toLocaleString('en-US')} ugnot
          </span>
        </div>

        <div className="conservation-bar" aria-label="Bounty escrow conservation bar">
          <div style={{ width: `${lockedPct}%`, backgroundColor: '#9a4d12' }} title="Locked" />
          <div style={{ width: `${claimablePct}%`, backgroundColor: '#3b82f6' }} title="Claimable" />
          <div style={{ width: `${claimedPct}%`, backgroundColor: '#1e3a8a' }} title="Claimed" />
          <div style={{ width: `${slashedPct}%`, backgroundColor: '#9e2a2b' }} title="Slashed Reserve" />
        </div>

        <div className="conservation-legend mono">
          <span className="legend-item">
            <span className="legend-swatch" style={{ backgroundColor: '#9a4d12' }} />
            Locked: {bounty.lockedUgnot.toLocaleString('en-US')}
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ backgroundColor: '#3b82f6' }} />
            Claimable: {bounty.claimableUgnot.toLocaleString('en-US')}
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ backgroundColor: '#1e3a8a' }} />
            Claimed: {bounty.claimedUgnot.toLocaleString('en-US')}
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ backgroundColor: '#9e2a2b' }} />
            Slashed reserve: {bounty.slashedUgnot.toLocaleString('en-US')} (gross{' '}
            {bounty.slashedTotalUgnot.toLocaleString('en-US')})
          </span>
        </div>
      </div>
    </div>
  );
};
