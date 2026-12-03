package bountypool

import (
	"chain/runtime"
	"strconv"
	"strings"

	"gno.land/p/nt/ufmt/v0"
)

// Render serves deterministic gnoweb markdown views for:
//   - "" or "/"     : BountyPool dashboard (pool conservation ledger & active bounties)
//   - "bounty/<id>" : Bounty detail, slot states, claim TTLs, reviewer tallies & claimables
//   - "audit"       : SHA-256 hash-chained protocol audit ledger
//   - "safety"      : Conservation invariant, anti-spam claim-bond slashing, and CEI rules
func Render(path string) string {
	clean := strings.Trim(strings.TrimSpace(path), "/")
	if clean == "" {
		return renderHome()
	}

	parts := strings.Split(clean, "/")
	switch {
	case len(parts) == 2 && parts[0] == "bounty":
		id, err := strconv.ParseUint(parts[1], 10, 64)
		if err != nil || id == 0 {
			return "# 404 — Invalid Bounty ID\n\nExpected `/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool:bounty/<id>`."
		}
		return renderBounty(id)
	case len(parts) == 1 && parts[0] == "audit":
		return renderAudit()
	case len(parts) == 1 && parts[0] == "safety":
		return renderSafety()
	default:
		return "# 404 — Route Not Found\n\nAvailable routes: `/`, `bounty/<id>`, `audit`, `safety`."
	}
}

func renderHome() string {
	curHeight := runtime.ChainHeight()
	var sb strings.Builder
	sb.WriteString("# BountyPool — Permissionless Bug & Task Bounty Escrow Realm\n\n")
	sb.WriteString("Permissionless task/bug bounty pools on Gno.land with anti-spam claim bonds, exclusive block-height claim TTLs, SHA-256 deliverable proofs, reviewer quorum payouts, and permissionless stale-claim slashing.\n\n")

	sb.WriteString("| Pool Metric | Value |\n")
	sb.WriteString("|---|---|\n")
	sb.WriteString(ufmt.Sprintf("| Chain / Block Height | `%s` @ `#%d` |\n", runtime.ChainID(), curHeight))
	sb.WriteString(ufmt.Sprintf("| Bounties / Audit Events | `%d` bounties · `%d` events |\n", bountiesByID.Size(), auditsBySeq.Size()))
	sb.WriteString(ufmt.Sprintf("| Total Deposited | `%d ugnot` |\n", totalDepositedUgnot))
	sb.WriteString(ufmt.Sprintf("| Locked Rewards + Claim Bonds | `%d ugnot` |\n", totalLockedUgnot))
	sb.WriteString(ufmt.Sprintf("| Claimable Pull Balances | `%d ugnot` |\n", totalClaimableUgnot))
	sb.WriteString(ufmt.Sprintf("| Claimed Payouts | `%d ugnot` |\n", totalClaimedUgnot))
	sb.WriteString(ufmt.Sprintf("| Slashed Treasury / Gross Slashed | `%d ugnot` / `%d ugnot` |\n", totalSlashedUgnot, totalSlashedBondGrossUgnot))
	sb.WriteString(ufmt.Sprintf("| Audit Chain Head | `%s` |\n\n", shortDigest(latestAuditDigest)))

	sb.WriteString("## Navigation\n\n")
	sb.WriteString("- [Audit Trail (:audit)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool:audit)\n")
	sb.WriteString("- [Safety & Conservation Invariants (:safety)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool:safety)\n\n")

	sb.WriteString("## Active & Settled Bounties\n\n")
	if bountiesByID.Size() == 0 {
		sb.WriteString("_No bounties posted yet. Call `PostBounty` with attached ugnot reward to open a bounty pool._\n\n")
	} else {
		sb.WriteString("| Bounty | Title | Status | Reward | Slots | Claim Bond | Claim TTL | Expiry | Detail |\n")
		sb.WriteString("|---|---|---|---|---|---|---|---|---|\n")
		bountiesByID.ReverseIterate("", "", func(_ string, val any) bool {
			b := val.(*Bounty)
			sb.WriteString(ufmt.Sprintf(
				"| #%d | %s | `%s` | %d | %d/%d | %d | %d blk | #%d | [View](:bounty/%d) |\n",
				b.ID,
				b.Title,
				b.statusLabel(curHeight),
				b.TotalRewardUgnot,
				b.ApprovedCount,
				b.MaxSlots,
				b.ClaimBondUgnot,
				b.ClaimTTLBlocks,
				b.ExpiresAtBlk,
				b.ID,
			))
			return false
		})
		sb.WriteString("\n")
	}

	sb.WriteString("## Recent Audit Events\n\n")
	sb.WriteString(renderAuditTable(6))
	return sb.String()
}

func renderBounty(id uint64) string {
	val := bountiesByID.Get(padUint64Key(id))
	b, ok := val.(*Bounty)
	if !ok || b == nil {
		return ufmt.Sprintf("# 404 — Bounty #%d Not Found\n\n[Back to BountyPool](:)", id)
	}
	curHeight := runtime.ChainHeight()

	var sb strings.Builder
	sb.WriteString(ufmt.Sprintf("# Bounty #%d — %s\n\n", b.ID, b.Title))
	if b.SpecURI != "" {
		sb.WriteString(ufmt.Sprintf("Spec URI: `%s`\n\n", b.SpecURI))
	}

	sb.WriteString("| Field | Value |\n")
	sb.WriteString("|---|---|\n")
	sb.WriteString(ufmt.Sprintf("| Status | `%s` (%d approved, %d reclaimed of %d slots) |\n", b.statusLabel(curHeight), b.ApprovedCount, b.ReclaimedCount, b.MaxSlots))
	sb.WriteString(ufmt.Sprintf("| Sponsor | `%s` |\n", b.Sponsor.String()))
	sb.WriteString(ufmt.Sprintf("| Reviewer Quorum | `%d of %d` reviewers |\n", b.QuorumThreshold, len(b.Reviewers)))
	sb.WriteString(ufmt.Sprintf("| Claim Bond / Claim TTL | `%d ugnot` / `%d blocks` |\n", b.ClaimBondUgnot, b.ClaimTTLBlocks))
	sb.WriteString(ufmt.Sprintf("| Bounty Expiry Block | `#%d` (current `#%d`) |\n", b.ExpiresAtBlk, curHeight))
	sb.WriteString(ufmt.Sprintf("| Slashed Bonds Gross (`SlashedTotalUgnot`) | `%d ugnot` |\n", b.SlashedTotalUgnot))
	sb.WriteString(ufmt.Sprintf("| Conservation (`Locked + Claimable + Claimed + Slashed == Deposited`) | `%d + %d + %d + %d == %d ugnot` |\n\n", b.LockedUgnot, b.ClaimableUgnot, b.ClaimedUgnot, b.SlashedUgnot, b.DepositedUgnot))

	sb.WriteString("## Bounty Slots\n\n")
	sb.WriteString("| Slot | Reward | Status | Hunter | Claim Deadline | Proof / Review |\n")
	sb.WriteString("|---|---|---|---|---|---|\n")
	for i := 0; i < len(b.Slots); i++ {
		s := b.Slots[i]
		hunterCol := "-"
		if s.Hunter.IsValid() {
			hunterCol = "`" + shortAddr(s.Hunter) + "`"
		}
		deadlineCol := "-"
		if s.ClaimDeadlineBlk > 0 {
			deadlineCol = "#" + strconv.FormatInt(s.ClaimDeadlineBlk, 10)
		}
		proofCol := "-"
		if s.Status == SlotSubmitted {
			proofCol = ufmt.Sprintf("`%s` (%dA/%dR)", shortDigest(s.WorkHashHex), s.ApproveVotes, s.RejectVotes)
		} else if s.WorkHashHex != "" {
			proofCol = "`" + shortDigest(s.WorkHashHex) + "`"
		} else if s.SlashCount > 0 {
			proofCol = ufmt.Sprintf("Reopened (%d slash)", s.SlashCount)
		}
		sb.WriteString(ufmt.Sprintf(
			"| #%d | %d ugnot | `%s` | %s | %s | %s |\n",
			s.Index,
			s.RewardUgnot,
			string(s.Status),
			hunterCol,
			deadlineCol,
			proofCol,
		))
	}
	sb.WriteString("\n")

	sb.WriteString("## Participant Pull Balances\n\n")
	sb.WriteString("| Participant | Claimable |\n")
	sb.WriteString("|---|---|\n")
	for i := 0; i < len(b.ParticipantAddrs); i++ {
		addr := b.ParticipantAddrs[i]
		sb.WriteString(ufmt.Sprintf("| `%s` | `%d ugnot` |\n", addr.String(), GetClaimable(b.ID, addr.String())))
	}
	sb.WriteString("\n[Back to Dashboard](:) · [Audit Trail](:audit)\n")
	return sb.String()
}

func renderAudit() string {
	var sb strings.Builder
	sb.WriteString("# BountyPool — SHA-256 Chained Audit Ledger\n\n")
	sb.WriteString(ufmt.Sprintf("Chain head digest: `%s`\n\n", latestAuditDigest))
	sb.WriteString(renderAuditTable(60))
	sb.WriteString("\n[Back to Dashboard](:)\n")
	return sb.String()
}

func renderAuditTable(limit int) string {
	if auditsBySeq.Size() == 0 {
		return "_No audit events recorded._\n"
	}
	var sb strings.Builder
	sb.WriteString("| Seq | Block | Action | Bounty | Slot | Actor | Amount | Digest |\n")
	sb.WriteString("|---|---|---|---|---|---|---|---|\n")
	count := 0
	auditsBySeq.ReverseIterate("", "", func(_ string, val any) bool {
		e := val.(*AuditEntry)
		slotCol := "-"
		if e.SlotIdx > 0 {
			slotCol = "#" + strconv.Itoa(e.SlotIdx)
		}
		sb.WriteString(ufmt.Sprintf(
			"| #%d | %d | `%s` | #%d | %s | `%s` | %d | `%s` |\n",
			e.Seq,
			e.Height,
			e.Action,
			e.BountyID,
			slotCol,
			shortAddr(e.Actor),
			e.AmountUgnot,
			shortDigest(e.Digest),
		))
		count++
		return count >= limit
	})
	return sb.String()
}

func renderSafety() string {
	var sb strings.Builder
	sb.WriteString("# BountyPool — Safety & Conservation Invariants\n\n")
	sb.WriteString("1. **Zero-Dust Multi-Slot Allocation:** Slots `1..N-1` receive `totalReward / N` and slot `N` absorbs `totalReward - sum(1..N-1)` so `sum(slotRewards) == totalRewardUgnot` with zero rounding dust.\n")
	sb.WriteString("2. **Anti-Spam Claim Bond & Exclusive Lock:** `ClaimBounty` requires exact `ClaimBondUgnot` attached and rejects Sponsor or appointed Reviewers from claiming slots.\n")
	sb.WriteString("3. **Stale Claim Expiry & Failed-Review Slashing:** `ExpireStaleClaim` (once `ChainHeight > ClaimDeadlineBlk` without submission) or reviewer rejection quorum slashes `ClaimBondLocked` (`SlashedTotalUgnot`) split 50% Sponsor compensation and 50% Treasury Slash Reserve, and cleanly reopens the slot as `OPEN`.\n")
	sb.WriteString("4. **Sponsor Expiry Reclamation (`ReclaimExpired`):** After `ChainHeight > ExpiresAtBlk`, Sponsor can reclaim all `OPEN` un-claimed slots without disturbing active `CLAIMED` or `SUBMITTED` slots.\n")
	sb.WriteString("5. **Strict Ledger Conservation & CEI Pull Claims:** `Locked + Claimable + Claimed + Slashed == Deposited` is asserted on-chain after every mutation, all mutating functions enforce `cur.Previous().IsUserCall()`, and `ClaimPayout` zeroes claimable state before `banker.SendCoins`.\n\n")
	sb.WriteString("[Back to Dashboard](:)\n")
	return sb.String()
}

func shortDigest(d string) string {
	if len(d) <= 16 {
		return d
	}
	return d[:10] + "..." + d[len(d)-6:]
}

func shortAddr(a address) string {
	s := a.String()
	if len(s) <= 14 {
		return s
	}
	return s[:8] + "..." + s[len(s)-4:]
}
