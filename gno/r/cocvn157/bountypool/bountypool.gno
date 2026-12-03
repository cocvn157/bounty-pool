package bountypool

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"chain/runtime/unsafe"
	"crypto/sha256"
	"encoding/hex"
	"strconv"
	"strings"

	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/seqid/v0"
	"gno.land/p/nt/ufmt/v0"
)

const genesisAuditDigest = "0000000000000000000000000000000000000000000000000000000000000000"

var (
	bountiesByID               *avl.Tree // padUint64Key(bountyID) -> *Bounty
	claimableByKey             *avl.Tree // claimKey(bountyID, addr) -> int64
	auditsBySeq                *avl.Tree // padUint64Key(seq) -> *AuditEntry
	nextBountySeq              seqid.ID
	nextAuditSeq               seqid.ID
	latestAuditDigest          string
	totalDepositedUgnot        int64
	totalLockedUgnot           int64
	totalClaimableUgnot        int64
	totalClaimedUgnot          int64
	totalSlashedUgnot          int64
	totalSlashedBondGrossUgnot int64
)

func init() {
	bountiesByID = avl.NewTree()
	claimableByKey = avl.NewTree()
	auditsBySeq = avl.NewTree()
	latestAuditDigest = genesisAuditDigest
}

// ComputeWorkDigest produces the canonical lowercase hex SHA-256 work proof digest:
// sha256("bountypool:v1|" + hunter + "|" + bountyID + "|" + slotIdx + "|" + deliverableURI + "|" + summary).
func ComputeWorkDigest(hunterStr string, bountyID uint64, slotIdx int, deliverableURI string, summary string) string {
	cleanHunter := strings.TrimSpace(hunterStr)
	preimage := "bountypool:v1|" +
		cleanHunter + "|" +
		strconv.FormatUint(bountyID, 10) + "|" +
		strconv.Itoa(slotIdx) + "|" +
		strings.TrimSpace(deliverableURI) + "|" +
		strings.TrimSpace(summary)
	sum := sha256.Sum256([]byte(preimage))
	return hex.EncodeToString(sum[:])
}

// PostBounty locks totalRewardUgnot (sent via OriginSend) across 1..12 bounty slots
// with an appointed reviewer quorum, anti-spam claim bond, claim TTL, and bounty expiry TTL.
func PostBounty(
	cur realm,
	title string,
	specURI string,
	reviewersCSV string,
	quorumThreshold int,
	maxSlots int,
	claimBondUgnot int64,
	claimTTLBlocks int64,
	bountyTTLBlocks int64,
) uint64 {
	require(cur.Previous().IsUserCall(), "PostBounty must be called directly by an EOA (maketx call)")
	sponsor := cur.Previous().Address()
	require(sponsor.IsValid(), "invalid sponsor address")

	cleanTitle := strings.TrimSpace(title)
	cleanSpec := strings.TrimSpace(specURI)
	require(len(cleanTitle) >= 3 && len(cleanTitle) <= MaxTitleLen, "title must be 3..96 chars")
	require(len(cleanSpec) <= MaxURILen, "specURI must be <= 280 chars")

	reviewers := parseReviewers(reviewersCSV, sponsor)
	require(quorumThreshold > len(reviewers)/2 && quorumThreshold <= len(reviewers), "quorumThreshold must be a strict majority within reviewer count")

	require(maxSlots >= 1 && maxSlots <= MaxSlots, "maxSlots must be 1..12")
	require(claimBondUgnot > 0, "claimBondUgnot must be positive")
	require(claimTTLBlocks >= 1 && claimTTLBlocks <= MaxClaimTTLBlocks, "claimTTLBlocks must be 1..500000")
	require(bountyTTLBlocks >= claimTTLBlocks && bountyTTLBlocks <= MaxBountyTTLBlks, "bountyTTLBlocks must be >= claimTTLBlocks and <= 1000000")

	sent := unsafe.OriginSend()
	totalReward := sent.AmountOf(DenomUgnot)
	require(totalReward >= int64(maxSlots), "PostBounty requires attached ugnot >= maxSlots")

	slots := buildSlots(maxSlots, totalReward)
	curHeight := runtime.ChainHeight()
	expiresAt := safeAddInt64(curHeight, bountyTTLBlocks)
	bountyID := uint64(nextBountySeq.Next())

	b := &Bounty{
		ID:               bountyID,
		Title:            cleanTitle,
		SpecURI:          cleanSpec,
		Sponsor:          sponsor,
		Reviewers:        reviewers,
		QuorumThreshold:  quorumThreshold,
		MaxSlots:         maxSlots,
		ClaimBondUgnot:   claimBondUgnot,
		ClaimTTLBlocks:   claimTTLBlocks,
		BountyTTLBlocks:  bountyTTLBlocks,
		CreatedAtBlk:     curHeight,
		ExpiresAtBlk:     expiresAt,
		TotalRewardUgnot: totalReward,
		DepositedUgnot:   totalReward,
		LockedUgnot:      totalReward,
		Slots:            slots,
		ParticipantAddrs: []address{sponsor},
	}

	assertBountyConservation(b)
	bountiesByID.Set(padUint64Key(bountyID), b)

	totalDepositedUgnot = safeAddInt64(totalDepositedUgnot, totalReward)
	totalLockedUgnot = safeAddInt64(totalLockedUgnot, totalReward)

	appendAudit(
		"BOUNTY_POSTED",
		bountyID,
		0,
		sponsor,
		totalReward,
		ufmt.Sprintf("slots=%d quorum=%d/%d bond=%d ttl=%d/%d", maxSlots, quorumThreshold, len(reviewers), claimBondUgnot, claimTTLBlocks, bountyTTLBlocks),
	)

	chain.Emit(
		"BountyPosted",
		"bounty_id", strconv.FormatUint(bountyID, 10),
		"sponsor", sponsor.String(),
		"total_reward_ugnot", strconv.FormatInt(totalReward, 10),
		"max_slots", strconv.Itoa(maxSlots),
		"claim_bond_ugnot", strconv.FormatInt(claimBondUgnot, 10),
		"claim_ttl_blocks", strconv.FormatInt(claimTTLBlocks, 10),
		"expires_at_blk", strconv.FormatInt(expiresAt, 10),
	)
	return bountyID
}

// ClaimBounty acquires an exclusive lock on an OPEN bounty slot by attaching exact ClaimBondUgnot.
func ClaimBounty(cur realm, bountyID uint64, slotIdx int) int64 {
	require(cur.Previous().IsUserCall(), "ClaimBounty must be called directly by an EOA")
	hunter := cur.Previous().Address()
	require(hunter.IsValid(), "invalid hunter address")

	b := mustGetBounty(bountyID)
	require(hunter != b.Sponsor, "sponsor cannot claim own bounty")
	require(!isReviewer(b, hunter), "appointed reviewer cannot claim bounty slot")

	curHeight := runtime.ChainHeight()
	require(curHeight <= b.ExpiresAtBlk, "bounty TTL has already expired")

	s := mustGetSlot(b, slotIdx)
	require(s.Status == SlotOpen, "bounty slot is not OPEN")

	attached := unsafe.OriginSend().AmountOf(DenomUgnot)
	require(attached == b.ClaimBondUgnot, "ClaimBounty requires exact ClaimBondUgnot attached")

	deadline := safeAddInt64(curHeight, b.ClaimTTLBlocks)

	s.Status = SlotClaimed
	s.Hunter = hunter
	s.ClaimBondLocked = attached
	s.ClaimedHeight = curHeight
	s.ClaimDeadlineBlk = deadline
	s.WorkHashHex = ""
	s.DeliverableURI = ""
	s.SubmittedHeight = 0
	s.ApproveVotes = 0
	s.RejectVotes = 0
	s.Votes = make([]ReviewVote, 0)

	ensureParticipant(b, hunter)

	b.DepositedUgnot = safeAddInt64(b.DepositedUgnot, attached)
	b.LockedUgnot = safeAddInt64(b.LockedUgnot, attached)
	totalDepositedUgnot = safeAddInt64(totalDepositedUgnot, attached)
	totalLockedUgnot = safeAddInt64(totalLockedUgnot, attached)

	assertBountyConservation(b)

	appendAudit(
		"BOUNTY_CLAIMED",
		bountyID,
		slotIdx,
		hunter,
		attached,
		ufmt.Sprintf("claim_deadline=#%d", deadline),
	)

	chain.Emit(
		"BountyClaimed",
		"bounty_id", strconv.FormatUint(bountyID, 10),
		"slot_idx", strconv.Itoa(slotIdx),
		"hunter", hunter.String(),
		"claim_bond_ugnot", strconv.FormatInt(attached, 10),
		"claim_deadline_blk", strconv.FormatInt(deadline, 10),
	)
	return deadline
}

// SubmitWork records the hunter's SHA-256 PR/deliverable hash before ClaimDeadlineBlk expires.
func SubmitWork(
	cur realm,
	bountyID uint64,
	slotIdx int,
	workHashHex string,
	deliverableURI string,
) {
	require(cur.Previous().IsUserCall(), "SubmitWork must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "SubmitWork does not accept attached ugnot")

	b := mustGetBounty(bountyID)
	s := mustGetSlot(b, slotIdx)
	require(s.Status == SlotClaimed, "bounty slot is not in CLAIMED state")
	require(caller == s.Hunter, "only active slot hunter can submit work")

	curHeight := runtime.ChainHeight()
	require(curHeight <= s.ClaimDeadlineBlk, "claim TTL has already expired")

	cleanHash := strings.ToLower(strings.TrimSpace(workHashHex))
	require(isValidHex64(cleanHash), "workHashHex must be a 64-character lowercase SHA-256 hex digest")

	cleanURI := strings.TrimSpace(deliverableURI)
	require(len(cleanURI) >= 3 && len(cleanURI) <= MaxURILen, "deliverableURI must be 3..280 chars")

	s.Status = SlotSubmitted
	s.WorkHashHex = cleanHash
	s.DeliverableURI = cleanURI
	s.SubmittedHeight = curHeight
	s.ApproveVotes = 0
	s.RejectVotes = 0
	s.Votes = make([]ReviewVote, 0)

	appendAudit(
		"WORK_SUBMITTED",
		bountyID,
		slotIdx,
		caller,
		s.RewardUgnot,
		ufmt.Sprintf("hash=%s uri=%s", cleanHash[:12], cleanURI),
	)

	chain.Emit(
		"WorkSubmitted",
		"bounty_id", strconv.FormatUint(bountyID, 10),
		"slot_idx", strconv.Itoa(slotIdx),
		"hunter", caller.String(),
		"work_hash", cleanHash,
		"deliverable_uri", cleanURI,
	)
}

// VoteReview records an appointed reviewer's vote on a submitted deliverable.
// Reaching approval quorum unlocks Reward + ClaimBond for the hunter; reaching rejection quorum
// slashes ClaimBond (50% Sponsor compensation / 50% Treasury Slash Reserve) and reopens the slot.
func VoteReview(
	cur realm,
	bountyID uint64,
	slotIdx int,
	approve bool,
	rationale string,
) string {
	require(cur.Previous().IsUserCall(), "VoteReview must be called directly by an EOA")
	rev := cur.Previous().Address()
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "VoteReview does not accept attached ugnot")

	b := mustGetBounty(bountyID)
	require(isReviewer(b, rev), "caller is not an appointed reviewer for this bounty")

	s := mustGetSlot(b, slotIdx)
	require(s.Status == SlotSubmitted, "bounty slot is not in SUBMITTED state")

	for i := 0; i < len(s.Votes); i++ {
		require(s.Votes[i].Reviewer != rev, "reviewer already voted on this submission")
	}

	cleanRationale := strings.TrimSpace(rationale)
	require(len(cleanRationale) >= 3 && len(cleanRationale) <= MaxNoteLen, "rationale must be 3..280 chars")

	curHeight := runtime.ChainHeight()
	s.Votes = append(s.Votes, ReviewVote{
		Reviewer:  rev,
		Approve:   approve,
		Rationale: cleanRationale,
		Height:    curHeight,
	})

	if approve {
		s.ApproveVotes++
	} else {
		s.RejectVotes++
	}

	appendAudit(
		"REVIEW_VOTE",
		bountyID,
		slotIdx,
		rev,
		0,
		ufmt.Sprintf("approve=%t tally=%d/%d|%d/%d %s", approve, s.ApproveVotes, b.QuorumThreshold, s.RejectVotes, b.QuorumThreshold, cleanRationale),
	)

	if s.ApproveVotes >= b.QuorumThreshold {
		hunter := s.Hunter
		bond := s.ClaimBondLocked
		payout := safeAddInt64(s.RewardUgnot, bond)

		s.Status = SlotApproved
		s.ClaimBondLocked = 0
		s.ResolvedHeight = curHeight
		s.ResolutionNote = "Reviewer quorum approved deliverable; reward + claim bond unlocked"

		b.LockedUgnot = safeSubInt64(b.LockedUgnot, payout)
		totalLockedUgnot = safeSubInt64(totalLockedUgnot, payout)
		addClaimable(b, hunter, payout)
		b.ApprovedCount++

		assertBountyConservation(b)

		appendAudit(
			"SLOT_APPROVED",
			bountyID,
			slotIdx,
			rev,
			payout,
			ufmt.Sprintf("hunter=%s reward=%d bond_refund=%d", hunter.String(), s.RewardUgnot, bond),
		)

		chain.Emit(
			"SlotApproved",
			"bounty_id", strconv.FormatUint(bountyID, 10),
			"slot_idx", strconv.Itoa(slotIdx),
			"hunter", hunter.String(),
			"payout_ugnot", strconv.FormatInt(payout, 10),
		)
		return "APPROVED"
	}

	if s.RejectVotes >= b.QuorumThreshold {
		slashedHunter := s.Hunter
		bond := s.ClaimBondLocked
		slashClaimBond(b, s, bond, "Submission rejected by reviewer quorum")

		assertBountyConservation(b)

		appendAudit(
			"SLOT_REJECTED_REOPENED",
			bountyID,
			slotIdx,
			rev,
			bond,
			ufmt.Sprintf("slashed_hunter=%s bond_slashed=%d slot_reopened=true", slashedHunter.String(), bond),
		)

		chain.Emit(
			"SlotReopened",
			"bounty_id", strconv.FormatUint(bountyID, 10),
			"slot_idx", strconv.Itoa(slotIdx),
			"reason", "REVIEW_REJECTED",
			"slashed_hunter", slashedHunter.String(),
			"slashed_bond_ugnot", strconv.FormatInt(bond, 10),
		)
		return "REOPENED"
	}

	return "VOTED"
}

// ExpireStaleClaim lets any EOA slash a stale CLAIMED slot after ClaimDeadlineBlk passes
// without a WorkSubmitted transition, reopening the slot for other hunters.
func ExpireStaleClaim(cur realm, bountyID uint64, slotIdx int) int64 {
	require(cur.Previous().IsUserCall(), "ExpireStaleClaim must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "ExpireStaleClaim does not accept attached ugnot")

	b := mustGetBounty(bountyID)
	s := mustGetSlot(b, slotIdx)
	require(s.Status == SlotClaimed, "bounty slot is not in CLAIMED state")

	curHeight := runtime.ChainHeight()
	require(curHeight > s.ClaimDeadlineBlk, "claim TTL has not expired yet")

	slashedHunter := s.Hunter
	bond := s.ClaimBondLocked
	slashClaimBond(b, s, bond, "Claim TTL expired without deliverable submission")

	assertBountyConservation(b)

	appendAudit(
		"CLAIM_EXPIRED_SLASHED",
		bountyID,
		slotIdx,
		caller,
		bond,
		ufmt.Sprintf("slashed_hunter=%s bond_slashed=%d slot_reopened=true", slashedHunter.String(), bond),
	)

	chain.Emit(
		"SlotReopened",
		"bounty_id", strconv.FormatUint(bountyID, 10),
		"slot_idx", strconv.Itoa(slotIdx),
		"reason", "CLAIM_TTL_EXPIRED",
		"slashed_hunter", slashedHunter.String(),
		"slashed_bond_ugnot", strconv.FormatInt(bond, 10),
	)
	return bond
}

// ReclaimExpired lets the bounty Sponsor reclaim all OPEN (un-claimed) slots once BountyTTLBlocks expires.
func ReclaimExpired(cur realm, bountyID uint64) int64 {
	require(cur.Previous().IsUserCall(), "ReclaimExpired must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "ReclaimExpired does not accept attached ugnot")

	b := mustGetBounty(bountyID)
	require(caller == b.Sponsor, "only bounty sponsor can reclaim expired slots")

	curHeight := runtime.ChainHeight()
	require(curHeight > b.ExpiresAtBlk, "bounty TTL has not expired yet")

	var reclaimed int64
	var reclaimedCount int
	for i := 0; i < len(b.Slots); i++ {
		s := b.Slots[i]
		if s.Status == SlotOpen {
			s.Status = SlotReclaimed
			s.ResolvedHeight = curHeight
			s.ResolutionNote = "Unclaimed slot reclaimed by sponsor after bounty TTL expiry"
			reclaimed = safeAddInt64(reclaimed, s.RewardUgnot)
			reclaimedCount++
		}
	}
	require(reclaimed > 0 && reclaimedCount > 0, "no OPEN un-claimed slots available to reclaim")

	b.LockedUgnot = safeSubInt64(b.LockedUgnot, reclaimed)
	totalLockedUgnot = safeSubInt64(totalLockedUgnot, reclaimed)
	addClaimable(b, b.Sponsor, reclaimed)
	b.ReclaimedCount += reclaimedCount

	assertBountyConservation(b)

	appendAudit(
		"BOUNTY_RECLAIMED",
		bountyID,
		0,
		caller,
		reclaimed,
		ufmt.Sprintf("reclaimed_slots=%d", reclaimedCount),
	)

	chain.Emit(
		"BountyReclaimed",
		"bounty_id", strconv.FormatUint(bountyID, 10),
		"sponsor", b.Sponsor.String(),
		"reclaimed_ugnot", strconv.FormatInt(reclaimed, 10),
		"reclaimed_slots", strconv.Itoa(reclaimedCount),
	)
	return reclaimed
}

// ClaimPayout transfers the caller's accrued claimable ugnot from a bounty using strict Checks-Effects-Interactions.
func ClaimPayout(cur realm, bountyID uint64) int64 {
	require(cur.Previous().IsUserCall(), "ClaimPayout must be called directly by an EOA")
	caller := cur.Previous().Address()
	require(caller.IsValid(), "invalid caller address")
	require(unsafe.OriginSend().AmountOf(DenomUgnot) == 0, "ClaimPayout does not accept attached ugnot")

	b := mustGetBounty(bountyID)
	key := claimKey(bountyID, caller)
	val := claimableByKey.Get(key)
	amount, ok := val.(int64)
	require(ok && amount > 0, "no claimable payout remaining for caller")

	// Checks-Effects-Interactions: zero claimable balance before external banker transfer
	claimableByKey.Set(key, int64(0))
	b.ClaimableUgnot = safeSubInt64(b.ClaimableUgnot, amount)
	b.ClaimedUgnot = safeAddInt64(b.ClaimedUgnot, amount)
	totalClaimableUgnot = safeSubInt64(totalClaimableUgnot, amount)
	totalClaimedUgnot = safeAddInt64(totalClaimedUgnot, amount)

	assertBountyConservation(b)
	appendAudit("PAYOUT_CLAIMED", bountyID, 0, caller, amount, b.Title)

	realmAddr := cur.Address()
	banker_ := banker.NewBanker(banker.BankerTypeRealmSend, cur)
	require(banker_.GetCoin(realmAddr, DenomUgnot) >= amount, "realm treasury deficit")
	banker_.SendCoins(realmAddr, caller, chain.NewCoins(chain.NewCoin(DenomUgnot, amount)))

	chain.Emit(
		"PayoutClaimed",
		"bounty_id", strconv.FormatUint(bountyID, 10),
		"recipient", caller.String(),
		"amount_ugnot", strconv.FormatInt(amount, 10),
	)
	return amount
}

// GetClaimable returns a participant's current unclaimed ugnot balance for a bounty.
func GetClaimable(bountyID uint64, addrStr string) int64 {
	addr := address(strings.TrimSpace(addrStr))
	if !addr.IsValid() {
		return 0
	}
	val := claimableByKey.Get(claimKey(bountyID, addr))
	amt, ok := val.(int64)
	if !ok {
		return 0
	}
	return amt
}

// GetPoolStats returns a defensive value-type snapshot of global BountyPool ledger metrics.
func GetPoolStats() PoolStats {
	return PoolStats{
		ChainID:                    runtime.ChainID(),
		BlockHeight:                runtime.ChainHeight(),
		BountyCount:                bountiesByID.Size(),
		AuditCount:                 auditsBySeq.Size(),
		TotalDepositedUgnot:        totalDepositedUgnot,
		TotalLockedUgnot:           totalLockedUgnot,
		TotalClaimableUgnot:        totalClaimableUgnot,
		TotalClaimedUgnot:          totalClaimedUgnot,
		TotalSlashedUgnot:          totalSlashedUgnot,
		TotalSlashedBondGrossUgnot: totalSlashedBondGrossUgnot,
		LatestAuditDigest:          latestAuditDigest,
	}
}

// GetPoolStatsJSON returns global ledger stats as deterministic JSON.
func GetPoolStatsJSON() string {
	s := GetPoolStats()
	var sb strings.Builder
	sb.WriteString("{")
	sb.WriteString(`"chainId":"` + jsonEscape(s.ChainID) + `",`)
	sb.WriteString(`"blockHeight":` + strconv.FormatInt(s.BlockHeight, 10) + ",")
	sb.WriteString(`"bountyCount":` + strconv.Itoa(s.BountyCount) + ",")
	sb.WriteString(`"auditCount":` + strconv.Itoa(s.AuditCount) + ",")
	sb.WriteString(`"totalDepositedUgnot":` + strconv.FormatInt(s.TotalDepositedUgnot, 10) + ",")
	sb.WriteString(`"totalLockedUgnot":` + strconv.FormatInt(s.TotalLockedUgnot, 10) + ",")
	sb.WriteString(`"totalClaimableUgnot":` + strconv.FormatInt(s.TotalClaimableUgnot, 10) + ",")
	sb.WriteString(`"totalClaimedUgnot":` + strconv.FormatInt(s.TotalClaimedUgnot, 10) + ",")
	sb.WriteString(`"totalSlashedUgnot":` + strconv.FormatInt(s.TotalSlashedUgnot, 10) + ",")
	sb.WriteString(`"totalSlashedBondGrossUgnot":` + strconv.FormatInt(s.TotalSlashedBondGrossUgnot, 10) + ",")
	sb.WriteString(`"latestAuditDigest":"` + s.LatestAuditDigest + `"`)
	sb.WriteString("}")
	return sb.String()
}

// GetBountyJSON returns a deterministic JSON snapshot of a bounty, its slots, review tallies, and conservation state.
func GetBountyJSON(bountyID uint64) string {
	b := mustGetBounty(bountyID)
	curHeight := runtime.ChainHeight()
	var sb strings.Builder
	sb.WriteString("{")
	sb.WriteString(`"id":` + strconv.FormatUint(b.ID, 10) + ",")
	sb.WriteString(`"title":"` + jsonEscape(b.Title) + `",`)
	sb.WriteString(`"specURI":"` + jsonEscape(b.SpecURI) + `",`)
	sb.WriteString(`"status":"` + b.statusLabel(curHeight) + `",`)
	sb.WriteString(`"sponsor":"` + b.Sponsor.String() + `",`)
	sb.WriteString(`"quorumThreshold":` + strconv.Itoa(b.QuorumThreshold) + ",")
	sb.WriteString(`"maxSlots":` + strconv.Itoa(b.MaxSlots) + ",")
	sb.WriteString(`"claimBondUgnot":` + strconv.FormatInt(b.ClaimBondUgnot, 10) + ",")
	sb.WriteString(`"claimTTLBlocks":` + strconv.FormatInt(b.ClaimTTLBlocks, 10) + ",")
	sb.WriteString(`"bountyTTLBlocks":` + strconv.FormatInt(b.BountyTTLBlocks, 10) + ",")
	sb.WriteString(`"createdAtBlk":` + strconv.FormatInt(b.CreatedAtBlk, 10) + ",")
	sb.WriteString(`"expiresAtBlk":` + strconv.FormatInt(b.ExpiresAtBlk, 10) + ",")
	sb.WriteString(`"totalRewardUgnot":` + strconv.FormatInt(b.TotalRewardUgnot, 10) + ",")
	sb.WriteString(`"depositedUgnot":` + strconv.FormatInt(b.DepositedUgnot, 10) + ",")
	sb.WriteString(`"lockedUgnot":` + strconv.FormatInt(b.LockedUgnot, 10) + ",")
	sb.WriteString(`"claimableUgnot":` + strconv.FormatInt(b.ClaimableUgnot, 10) + ",")
	sb.WriteString(`"claimedUgnot":` + strconv.FormatInt(b.ClaimedUgnot, 10) + ",")
	sb.WriteString(`"slashedUgnot":` + strconv.FormatInt(b.SlashedUgnot, 10) + ",")
	sb.WriteString(`"slashedTotalUgnot":` + strconv.FormatInt(b.SlashedTotalUgnot, 10) + ",")
	sb.WriteString(`"reviewers":[`)
	for i := 0; i < len(b.Reviewers); i++ {
		if i > 0 {
			sb.WriteString(",")
		}
		sb.WriteString(`"` + b.Reviewers[i].String() + `"`)
	}
	sb.WriteString(`],"slots":[`)
	for i := 0; i < len(b.Slots); i++ {
		if i > 0 {
			sb.WriteString(",")
		}
		s := b.Slots[i]
		hunterStr := ""
		if s.Hunter.IsValid() {
			hunterStr = s.Hunter.String()
		}
		sb.WriteString("{")
		sb.WriteString(`"index":` + strconv.Itoa(s.Index) + ",")
		sb.WriteString(`"rewardUgnot":` + strconv.FormatInt(s.RewardUgnot, 10) + ",")
		sb.WriteString(`"status":"` + string(s.Status) + `",`)
		sb.WriteString(`"hunter":"` + hunterStr + `",`)
		sb.WriteString(`"claimBondLocked":` + strconv.FormatInt(s.ClaimBondLocked, 10) + ",")
		sb.WriteString(`"claimedHeight":` + strconv.FormatInt(s.ClaimedHeight, 10) + ",")
		sb.WriteString(`"claimDeadlineBlk":` + strconv.FormatInt(s.ClaimDeadlineBlk, 10) + ",")
		sb.WriteString(`"workHashHex":"` + s.WorkHashHex + `",`)
		sb.WriteString(`"deliverableURI":"` + jsonEscape(s.DeliverableURI) + `",`)
		sb.WriteString(`"submittedHeight":` + strconv.FormatInt(s.SubmittedHeight, 10) + ",")
		sb.WriteString(`"approveVotes":` + strconv.Itoa(s.ApproveVotes) + ",")
		sb.WriteString(`"rejectVotes":` + strconv.Itoa(s.RejectVotes) + ",")
		sb.WriteString(`"slashCount":` + strconv.Itoa(s.SlashCount) + ",")
		sb.WriteString(`"resolvedHeight":` + strconv.FormatInt(s.ResolvedHeight, 10) + ",")
		sb.WriteString(`"resolutionNote":"` + jsonEscape(s.ResolutionNote) + `"`)
		sb.WriteString("}")
	}
	sb.WriteString("]}")
	return sb.String()
}

func slashClaimBond(b *Bounty, s *BountySlot, bond int64, reason string) {
	sponsorComp := mulDivBps(bond, 5000)
	treasurySlash := safeSubInt64(bond, sponsorComp)

	b.LockedUgnot = safeSubInt64(b.LockedUgnot, bond)
	totalLockedUgnot = safeSubInt64(totalLockedUgnot, bond)

	if sponsorComp > 0 {
		addClaimable(b, b.Sponsor, sponsorComp)
	}
	b.SlashedUgnot = safeAddInt64(b.SlashedUgnot, treasurySlash)
	b.SlashedTotalUgnot = safeAddInt64(b.SlashedTotalUgnot, bond)
	totalSlashedUgnot = safeAddInt64(totalSlashedUgnot, treasurySlash)
	totalSlashedBondGrossUgnot = safeAddInt64(totalSlashedBondGrossUgnot, bond)

	// Reopen slot cleanly while preserving slash history
	s.Status = SlotOpen
	s.Hunter = address("")
	s.ClaimBondLocked = 0
	s.ClaimedHeight = 0
	s.ClaimDeadlineBlk = 0
	s.WorkHashHex = ""
	s.DeliverableURI = ""
	s.SubmittedHeight = 0
	s.ApproveVotes = 0
	s.RejectVotes = 0
	s.Votes = make([]ReviewVote, 0)
	s.SlashCount++
	s.LastSlashReason = reason
}

func parseReviewers(csv string, sponsor address) []address {
	parts := strings.Split(csv, ",")
	revs := make([]address, 0, len(parts))
	for i := 0; i < len(parts); i++ {
		trimmed := strings.TrimSpace(parts[i])
		if trimmed == "" {
			continue
		}
		addr := address(trimmed)
		require(addr.IsValid(), "invalid reviewer address")
		require(addr != sponsor, "reviewer cannot be bounty sponsor")
		for j := 0; j < len(revs); j++ {
			require(revs[j] != addr, "duplicate reviewer address")
		}
		revs = append(revs, addr)
	}
	require(len(revs) >= 1 && len(revs) <= MaxReviewers, "bounty requires 1..9 reviewers")
	return revs
}

func buildSlots(maxSlots int, totalReward int64) []*BountySlot {
	slots := make([]*BountySlot, maxSlots)
	base := totalReward / int64(maxSlots)
	var allocated int64
	for i := 0; i < maxSlots; i++ {
		var amt int64
		if i < maxSlots-1 {
			amt = base
			allocated = safeAddInt64(allocated, amt)
		} else {
			amt = safeSubInt64(totalReward, allocated)
		}
		require(amt > 0, "slot reward must be positive")
		slots[i] = &BountySlot{
			Index:       i + 1,
			RewardUgnot: amt,
			Status:      SlotOpen,
			Votes:       make([]ReviewVote, 0),
		}
	}
	return slots
}

func addClaimable(b *Bounty, addr address, amount int64) {
	if amount <= 0 {
		return
	}
	ensureParticipant(b, addr)
	key := claimKey(b.ID, addr)
	var curAmt int64
	if existing := claimableByKey.Get(key); existing != nil {
		curAmt = existing.(int64)
	}
	claimableByKey.Set(key, safeAddInt64(curAmt, amount))
	b.ClaimableUgnot = safeAddInt64(b.ClaimableUgnot, amount)
	totalClaimableUgnot = safeAddInt64(totalClaimableUgnot, amount)
}

func ensureParticipant(b *Bounty, addr address) {
	for i := 0; i < len(b.ParticipantAddrs); i++ {
		if b.ParticipantAddrs[i] == addr {
			return
		}
	}
	b.ParticipantAddrs = append(b.ParticipantAddrs, addr)
}

func isReviewer(b *Bounty, addr address) bool {
	for i := 0; i < len(b.Reviewers); i++ {
		if b.Reviewers[i] == addr {
			return true
		}
	}
	return false
}

func assertBountyConservation(b *Bounty) {
	lhs := safeAddInt64(
		safeAddInt64(b.LockedUgnot, b.ClaimableUgnot),
		safeAddInt64(b.ClaimedUgnot, b.SlashedUgnot),
	)
	require(lhs == b.DepositedUgnot, "bounty ledger conservation invariant violated")
}

func mustGetBounty(bountyID uint64) *Bounty {
	b, ok := bountiesByID.Get(padUint64Key(bountyID)).(*Bounty)
	require(ok && b != nil, "bounty not found")
	return b
}

func mustGetSlot(b *Bounty, slotIdx int) *BountySlot {
	require(slotIdx >= 1 && slotIdx <= len(b.Slots), "slot index out of bounds")
	return b.Slots[slotIdx-1]
}

func appendAudit(action string, bountyID uint64, slotIdx int, actor address, amountUgnot int64, note string) {
	seq := uint64(nextAuditSeq.Next())
	height := runtime.ChainHeight()
	prev := latestAuditDigest

	payload := ufmt.Sprintf(
		"%s|%d|%d|%s|%d|%d|%s|%d|%s",
		prev,
		seq,
		height,
		action,
		bountyID,
		slotIdx,
		actor.String(),
		amountUgnot,
		note,
	)
	sum := sha256.Sum256([]byte(payload))
	digest := hex.EncodeToString(sum[:])

	entry := &AuditEntry{
		Seq:         seq,
		Height:      height,
		Action:      action,
		BountyID:    bountyID,
		SlotIdx:     slotIdx,
		Actor:       actor,
		AmountUgnot: amountUgnot,
		Note:        note,
		PrevDigest:  prev,
		Digest:      digest,
	}
	auditsBySeq.Set(padUint64Key(seq), entry)
	latestAuditDigest = digest
}
