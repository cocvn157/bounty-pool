import React, { useEffect, useState } from 'react';
import {
  Plus,
  FastForward,
  Lock,
  FileCheck2,
  Gavel,
  CheckCircle2,
  ClockAlert,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import {
  DEMO_ADDRESSES,
  computeWorkDigest,
  type BountyPoolRealm,
} from '../engine/bountyPoolRealm';
import { SlotDiagram } from './SlotDiagram';

interface BountyWorkbenchProps {
  realm: BountyPoolRealm;
  selectedBountyId: number;
  onSelectBounty: (id: number) => void;
  onMutate: () => void;
  onFeedback: (type: 'success' | 'error', text: string) => void;
}

export const BountyWorkbench: React.FC<BountyWorkbenchProps> = ({
  realm,
  selectedBountyId,
  onSelectBounty,
  onMutate,
  onFeedback,
}) => {
  const bounties = realm.listBounties();
  const bounty = bounties.find((b) => b.id === selectedBountyId) ?? bounties[0];

  const [selectedSlotIdx, setSelectedSlotIdx] = useState<number>(1);
  const [showPostForm, setShowPostForm] = useState<boolean>(false);

  // PostBounty form state
  const [newTitle, setNewTitle] = useState('Parallel Proof Batch Verifier');
  const [newSpecURI, setNewSpecURI] = useState('https://github.com/cocvn157/bounty-pool/issues/4');
  const [newReward, setNewReward] = useState('900000');
  const [newSlots, setNewSlots] = useState('3');
  const [newClaimBond, setNewClaimBond] = useState('50000');
  const [newClaimTTL, setNewClaimTTL] = useState('20');
  const [newBountyTTL, setNewBountyTTL] = useState('120');

  // ClaimBounty form state
  const [claimHunter, setClaimHunter] = useState<string>(DEMO_ADDRESSES.hunter1);

  // SubmitWork form state
  const [deliverableURI, setDeliverableURI] = useState('https://github.com/cocvn157/bounty-pool/pull/18');
  const [workSummary, setWorkSummary] = useState('Deterministic fix with edge-case test coverage');

  // VoteReview form state
  const [reviewerActor, setReviewerActor] = useState<string>(DEMO_ADDRESSES.rev2);
  const [revRationale, setRevRationale] = useState('Verified PR commit and deterministic test output');

  useEffect(() => {
    if (!bounty) return;
    const active =
      bounty.slots.find((s) => s.status === 'SUBMITTED' || s.status === 'CLAIMED' || s.status === 'OPEN') ??
      bounty.slots[0];
    if (active) {
      setSelectedSlotIdx(active.index);
    }
  }, [bounty?.id]);

  const activeSlot =
    bounty?.slots.find((s) => s.index === selectedSlotIdx) ?? bounty?.slots[0];

  const liveDigest =
    bounty && activeSlot
      ? computeWorkDigest(
          activeSlot.hunter || claimHunter,
          bounty.id,
          activeSlot.index,
          deliverableURI,
          workSummary,
        )
      : '';

  const runAction = (fn: () => string) => {
    try {
      const msg = fn();
      onMutate();
      onFeedback('success', msg);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : String(err));
    }
  };

  const handlePostBounty = (e: React.FormEvent) => {
    e.preventDefault();
    runAction(() => {
      const revs = `${DEMO_ADDRESSES.rev1},${DEMO_ADDRESSES.rev2},${DEMO_ADDRESSES.rev3}`;
      const bid = realm.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: Number(newReward) },
        newTitle,
        newSpecURI,
        revs,
        2,
        Number(newSlots),
        Number(newClaimBond),
        Number(newClaimTTL),
        Number(newBountyTTL),
      );
      onSelectBounty(bid);
      setShowPostForm(false);
      return `Posted Bounty #${bid} locking ${Number(newReward).toLocaleString('en-US')} ugnot across ${newSlots} slots.`;
    });
  };

  const audits = realm
    .listAudits()
    .filter((a) => (bounty ? a.bountyId === bounty.id : true))
    .slice(0, 8);

  const hasReclaimableSlots =
    Boolean(bounty) &&
    realm.blockHeight > (bounty?.expiresAtBlk ?? 0) &&
    Boolean(bounty?.slots.some((s) => s.status === 'OPEN'));

  return (
    <div className="two-col-asymmetric">
      <div className="stack-md">
        <section className="panel stack-md">
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="panel-title">Bounty pool &amp; block height</h2>
              <p className="panel-subtitle">
                Select a bounty or advance chain height to test claim TTL expiry and sponsor reclamation
              </p>
            </div>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  runAction(() => {
                    const h = realm.advanceBlocks(5);
                    return `Advanced chain height by +5 blocks to #${h.toLocaleString('en-US')}.`;
                  })
                }
              >
                <FastForward size={13} strokeWidth={1.5} />
                +5 blk
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  runAction(() => {
                    const h = realm.advanceBlocks(30);
                    return `Advanced chain height by +30 blocks to #${h.toLocaleString('en-US')}.`;
                  })
                }
              >
                <FastForward size={13} strokeWidth={1.5} />
                +30 blk
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setShowPostForm((v) => !v)}
              >
                <Plus size={14} strokeWidth={1.5} />
                {showPostForm ? 'Close form' : 'Post bounty'}
              </button>
            </div>
          </div>

          {showPostForm && (
            <form
              onSubmit={handlePostBounty}
              className="stack-md"
              style={{
                border: '1px solid var(--border)',
                borderRadius: 12,
                padding: 16,
                backgroundColor: 'var(--surface-raised)',
              }}
            >
              <div className="form-grid-2">
                <div>
                  <label className="field-label" htmlFor="bounty-title">
                    Bounty title
                  </label>
                  <input
                    id="bounty-title"
                    className="input"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="bounty-spec">
                    Specification URI
                  </label>
                  <input
                    id="bounty-spec"
                    className="input mono"
                    value={newSpecURI}
                    onChange={(e) => setNewSpecURI(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-grid-3">
                <div>
                  <label className="field-label" htmlFor="bounty-reward">
                    Total reward (ugnot)
                  </label>
                  <input
                    id="bounty-reward"
                    type="number"
                    className="input mono"
                    value={newReward}
                    onChange={(e) => setNewReward(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="bounty-slots">
                    Max slots (1..12)
                  </label>
                  <input
                    id="bounty-slots"
                    type="number"
                    className="input mono"
                    value={newSlots}
                    onChange={(e) => setNewSlots(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="bounty-bond">
                    Anti-spam claim bond (ugnot)
                  </label>
                  <input
                    id="bounty-bond"
                    type="number"
                    className="input mono"
                    value={newClaimBond}
                    onChange={(e) => setNewClaimBond(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div>
                  <label className="field-label" htmlFor="bounty-claim-ttl">
                    Claim TTL (blocks)
                  </label>
                  <input
                    id="bounty-claim-ttl"
                    type="number"
                    className="input mono"
                    value={newClaimTTL}
                    onChange={(e) => setNewClaimTTL(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="bounty-ttl">
                    Bounty expiry TTL (blocks)
                  </label>
                  <input
                    id="bounty-ttl"
                    type="number"
                    className="input mono"
                    value={newBountyTTL}
                    onChange={(e) => setNewBountyTTL(e.target.value)}
                  />
                </div>
              </div>

              <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-primary btn-sm">
                  PostBounty &amp; lock reward
                </button>
              </div>
            </form>
          )}

          <div className="bounty-list-grid">
            {bounties.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`bounty-item ${bounty?.id === item.id ? 'selected' : ''}`}
                onClick={() => onSelectBounty(item.id)}
              >
                <div className="row-wrap" style={{ justifyContent: 'space-between', width: '100%' }}>
                  <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Bounty #{item.id}
                  </span>
                  <span className={`badge badge-${item.status.toLowerCase()}`}>
                    {item.status}
                  </span>
                </div>
                <div style={{ fontWeight: 600, fontSize: 14, lineHeight: 1.3 }}>
                  {item.title}
                </div>
                <div className="row-wrap mono" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 'auto' }}>
                  <span>{item.totalRewardUgnot.toLocaleString('en-US')} ugnot</span>
                  <span>·</span>
                  <span>
                    {item.approvedCount}/{item.maxSlots} slots
                  </span>
                  <span>·</span>
                  <span>Bond {item.claimBondUgnot.toLocaleString('en-US')}</span>
                </div>
              </button>
            ))}
          </div>
        </section>

        {bounty && (
          <section className="panel stack-md">
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="panel-title">
                  Bounty #{bounty.id} slots &amp; escrow conservation
                </h2>
                <p className="panel-subtitle mono" style={{ fontSize: 12 }}>
                  {bounty.specURI}
                </p>
              </div>
              <div className="row-wrap">
                <span className="badge badge-open mono">
                  Quorum {bounty.quorumThreshold} of {bounty.reviewers.length} · Expires #{bounty.expiresAtBlk.toLocaleString('en-US')}
                </span>
                {hasReclaimableSlots && (
                  <button
                    type="button"
                    className="btn btn-copper btn-sm"
                    onClick={() =>
                      runAction(() => {
                        const reclaimed = realm.reclaimExpired(
                          { address: bounty.sponsor, isUserCall: true },
                          bounty.id,
                        );
                        return `Reclaimed ${reclaimed.toLocaleString('en-US')} ugnot from expired OPEN slots for Sponsor.`;
                      })
                    }
                  >
                    <RotateCcw size={13} strokeWidth={1.5} />
                    ReclaimExpired (Sponsor)
                  </button>
                )}
              </div>
            </div>

            <SlotDiagram
              bounty={bounty}
              blockHeight={realm.blockHeight}
              selectedSlotIdx={activeSlot?.index ?? 1}
              onSelectSlot={setSelectedSlotIdx}
            />

            {activeSlot && (
              <div
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: 16,
                  backgroundColor: 'var(--surface-raised)',
                }}
                className="stack-md"
              >
                <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>
                      Slot #{activeSlot.index} · {activeSlot.rewardUgnot.toLocaleString('en-US')} ugnot reward
                    </div>
                    <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      Claim bond: {bounty.claimBondUgnot.toLocaleString('en-US')} ugnot · Claim TTL: {bounty.claimTTLBlocks} blocks
                      {activeSlot.slashCount > 0 ? ` · Prior slashes: ${activeSlot.slashCount}` : ''}
                    </div>
                  </div>
                  <span className={`badge badge-${activeSlot.status.toLowerCase()}`}>
                    {activeSlot.status}
                  </span>
                </div>

                {activeSlot.status === 'OPEN' && (
                  <div className="stack-sm">
                    {activeSlot.lastSlashReason && (
                      <div className="seal-box">
                        Last reopen reason: {activeSlot.lastSlashReason}
                      </div>
                    )}
                    <div className="form-grid-2">
                      <div>
                        <label className="field-label" htmlFor="claim-hunter">
                          Claiming hunter address
                        </label>
                        <select
                          id="claim-hunter"
                          className="select mono"
                          value={claimHunter}
                          onChange={(e) => setClaimHunter(e.target.value)}
                        >
                          <option value={DEMO_ADDRESSES.hunter1}>
                            Hunter #1 ({DEMO_ADDRESSES.hunter1.slice(0, 12)}...)
                          </option>
                          <option value={DEMO_ADDRESSES.hunter2}>
                            Hunter #2 ({DEMO_ADDRESSES.hunter2.slice(0, 12)}...)
                          </option>
                        </select>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-copper btn-sm"
                          onClick={() =>
                            runAction(() => {
                              const deadline = realm.claimBounty(
                                {
                                  address: claimHunter,
                                  isUserCall: true,
                                  sentUgnot: bounty.claimBondUgnot,
                                },
                                bounty.id,
                                activeSlot.index,
                              );
                              return `Locked Slot #${activeSlot.index} with ${bounty.claimBondUgnot.toLocaleString('en-US')} ugnot bond until block #${deadline.toLocaleString('en-US')}.`;
                            })
                          }
                        >
                          <Lock size={14} strokeWidth={1.5} />
                          ClaimBounty ({bounty.claimBondUgnot.toLocaleString('en-US')} ugnot bond)
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {activeSlot.status === 'CLAIMED' && (
                  <div className="stack-md">
                    <div className="seal-box">
                      Active Hunter: {activeSlot.hunter}
                      <br />
                      Bond Locked: {activeSlot.claimBondLocked.toLocaleString('en-US')} ugnot
                      <br />
                      Claim Deadline: #{activeSlot.claimDeadlineBlk.toLocaleString('en-US')} (current #{realm.blockHeight.toLocaleString('en-US')})
                    </div>

                    <div className="form-grid-2">
                      <div>
                        <label className="field-label" htmlFor="work-uri">
                          PR / deliverable URI
                        </label>
                        <input
                          id="work-uri"
                          className="input mono"
                          value={deliverableURI}
                          onChange={(e) => setDeliverableURI(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="field-label" htmlFor="work-summary">
                          Deliverable summary (hashed via ComputeWorkDigest)
                        </label>
                        <input
                          id="work-summary"
                          className="input"
                          value={workSummary}
                          onChange={(e) => setWorkSummary(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="seal-box">
                      Work SHA-256: {liveDigest}
                    </div>

                    <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={() =>
                          runAction(() => {
                            const slashed = realm.expireStaleClaim(
                              { address: DEMO_ADDRESSES.hunter2, isUserCall: true },
                              bounty.id,
                              activeSlot.index,
                            );
                            return `Expired stale claim on Slot #${activeSlot.index}: slashed ${slashed.toLocaleString('en-US')} ugnot bond and reopened slot.`;
                          })
                        }
                      >
                        <ClockAlert size={14} strokeWidth={1.5} />
                        ExpireStaleClaim (Slash &amp; Reopen)
                      </button>

                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() =>
                          runAction(() => {
                            realm.submitWork(
                              { address: activeSlot.hunter, isUserCall: true },
                              bounty.id,
                              activeSlot.index,
                              liveDigest,
                              deliverableURI,
                            );
                            return `Submitted SHA-256 deliverable for Slot #${activeSlot.index} to reviewer quorum.`;
                          })
                        }
                      >
                        <FileCheck2 size={14} strokeWidth={1.5} />
                        SubmitWork (Hunter)
                      </button>
                    </div>
                  </div>
                )}

                {activeSlot.status === 'SUBMITTED' && (
                  <div className="stack-md">
                    <div className="seal-box">
                      Hunter: {activeSlot.hunter}
                      <br />
                      Deliverable URI: {activeSlot.deliverableURI}
                      <br />
                      Work Hash: {activeSlot.workHashHex}
                      <br />
                      Reviewer Tally: {activeSlot.approveVotes} Approve / {activeSlot.rejectVotes} Reject (needs {bounty.quorumThreshold} of {bounty.reviewers.length})
                    </div>

                    <div className="form-grid-2">
                      <div>
                        <label className="field-label" htmlFor="rev-select">
                          Voting reviewer
                        </label>
                        <select
                          id="rev-select"
                          className="select mono"
                          value={reviewerActor}
                          onChange={(e) => setReviewerActor(e.target.value)}
                        >
                          {bounty.reviewers.map((rev, idx) => (
                            <option key={rev} value={rev}>
                              Reviewer #{idx + 1} ({rev.slice(0, 12)}...)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="field-label" htmlFor="rev-rationale">
                          Review rationale
                        </label>
                        <input
                          id="rev-rationale"
                          className="input"
                          value={revRationale}
                          onChange={(e) => setRevRationale(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={() =>
                          runAction(() => {
                            const out = realm.voteReview(
                              { address: reviewerActor, isUserCall: true },
                              bounty.id,
                              activeSlot.index,
                              false,
                              revRationale,
                            );
                            return `Reviewer voted REJECT on Slot #${activeSlot.index} -> outcome: ${out}.`;
                          })
                        }
                      >
                        <Gavel size={14} strokeWidth={1.5} />
                        Reject &amp; Slash Bond
                      </button>

                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() =>
                          runAction(() => {
                            const out = realm.voteReview(
                              { address: reviewerActor, isUserCall: true },
                              bounty.id,
                              activeSlot.index,
                              true,
                              revRationale,
                            );
                            return `Reviewer voted APPROVE on Slot #${activeSlot.index} -> outcome: ${out}.`;
                          })
                        }
                      >
                        <CheckCircle2 size={14} strokeWidth={1.5} />
                        Approve Slot (Unlock Payout)
                      </button>
                    </div>
                  </div>
                )}

                {(activeSlot.status === 'APPROVED' || activeSlot.status === 'RECLAIMED') && (
                  <div className="seal-box">
                    Settled at block #{activeSlot.resolvedHeight.toLocaleString('en-US')}: {activeSlot.resolutionNote}
                    {activeSlot.workHashHex ? (
                      <>
                        <br />
                        Work Hash: {activeSlot.workHashHex}
                      </>
                    ) : null}
                  </div>
                )}
              </div>
            )}

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Slot</th>
                    <th className="num-col">Reward (ugnot)</th>
                    <th>Status</th>
                    <th>Hunter</th>
                    <th>TTL / Quorum</th>
                    <th className="num-col">Slashes</th>
                  </tr>
                </thead>
                <tbody>
                  {bounty.slots.map((s) => (
                    <tr
                      key={s.index}
                      onClick={() => setSelectedSlotIdx(s.index)}
                      style={{
                        cursor: 'pointer',
                        backgroundColor:
                          s.index === activeSlot?.index ? 'var(--accent-soft)' : undefined,
                      }}
                    >
                      <td className="mono">Slot #{s.index}</td>
                      <td className="num-col">{s.rewardUgnot.toLocaleString('en-US')}</td>
                      <td>
                        <span className={`badge badge-${s.status.toLowerCase()}`}>
                          {s.status}
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {s.hunter ? `${s.hunter.slice(0, 8)}...${s.hunter.slice(-4)}` : '-'}
                      </td>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {s.status === 'SUBMITTED'
                          ? `${s.approveVotes}A / ${s.rejectVotes}R`
                          : s.claimDeadlineBlk > 0
                            ? `#${s.claimDeadlineBlk.toLocaleString('en-US')}`
                            : '-'}
                      </td>
                      <td className="num-col">{s.slashCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      <div className="stack-md">
        {bounty && (
          <section className="panel stack-md">
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="panel-title">Participant pull payouts</h2>
                <p className="panel-subtitle">
                  Checks-Effects-Interactions withdrawals for Bounty #{bounty.id}
                </p>
              </div>
              <Wallet size={16} strokeWidth={1.5} color="var(--text-muted)" />
            </div>

            <div className="stack-sm">
              {Object.entries(bounty.claimableByAddr).map(([addr, claimable]) => {
                const roleLabel =
                  addr === bounty.sponsor
                    ? 'Sponsor'
                    : addr === DEMO_ADDRESSES.hunter1
                      ? 'Hunter #1'
                      : addr === DEMO_ADDRESSES.hunter2
                        ? 'Hunter #2'
                        : 'Participant';
                return (
                  <div
                    key={addr}
                    style={{
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      padding: 12,
                      backgroundColor: 'var(--surface-raised)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{roleLabel}</div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {addr.slice(0, 12)}...{addr.slice(-6)}
                      </div>
                      <div className="mono" style={{ fontSize: 12, marginTop: 2 }}>
                        Claimable: <strong>{claimable.toLocaleString('en-US')} ugnot</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={claimable <= 0}
                      onClick={() =>
                        runAction(() => {
                          const paid = realm.claimPayout(
                            { address: addr, isUserCall: true },
                            bounty.id,
                          );
                          return `ClaimPayout transferred ${paid.toLocaleString('en-US')} ugnot to ${roleLabel}.`;
                        })
                      }
                    >
                      ClaimPayout
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <section className="panel stack-md">
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <div>
              <h2 className="panel-title">SHA-256 chained audit trail</h2>
              <p className="panel-subtitle">Tamper-evident event log for selected bounty</p>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Seq</th>
                  <th>Action</th>
                  <th className="num-col">Amount</th>
                  <th>Digest</th>
                </tr>
              </thead>
              <tbody>
                {audits.map((entry) => (
                  <tr key={entry.seq}>
                    <td className="mono">#{entry.seq}</td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {entry.action}
                      {entry.slotIdx > 0 ? ` (S${entry.slotIdx})` : ''}
                    </td>
                    <td className="num-col">{entry.amountUgnot.toLocaleString('en-US')}</td>
                    <td className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {entry.digest.slice(0, 10)}...
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
