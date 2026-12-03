package bountypool

import (
	"chain"
	"chain/banker"
	"chain/runtime"
	"strings"
	"testing"

	"gno.land/p/nt/avl/v0"
	"gno.land/p/nt/seqid/v0"
)

const (
	sponsorAddr = address("g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5")
	hunter1Addr = address("g1us8428u2a5satrlxzagqqa5m6vmuze025anjlj")
	hunter2Addr = address("g10p5yt46ypn5wey48zqevauwjlyaghh5vtdz7yg")
	rev1Addr    = address("g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec")
	rev2Addr    = address("g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4")
	rev3Addr    = address("g1wymu47drhr0kuq2098m792lytgtj2nyx77yrsm")
)

func realmAddr() address {
	return chain.PackageAddress("gno.land/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool")
}

func resetForTest() {
	bountiesByID = avl.NewTree()
	claimableByKey = avl.NewTree()
	auditsBySeq = avl.NewTree()
	nextBountySeq = seqid.ID(0)
	nextAuditSeq = seqid.ID(0)
	latestAuditDigest = genesisAuditDigest
	totalDepositedUgnot = 0
	totalLockedUgnot = 0
	totalClaimableUgnot = 0
	totalClaimedUgnot = 0
	totalSlashedUgnot = 0
	totalSlashedBondGrossUgnot = 0
}

func assertPanics(t *testing.T, label string, fn func()) {
	t.Helper()
	if rec := revive(fn); rec == nil {
		t.Fatalf("expected panic for %s, but succeeded", label)
	}
}

func fundSend(addr address, ugnot int64) {
	testing.SetOriginCaller(addr)
	if ugnot > 0 {
		coins := chain.NewCoins(chain.NewCoin("ugnot", ugnot))
		testing.SetOriginSend(coins)
		testing.IssueCoins(realmAddr(), coins)
	} else {
		testing.SetOriginSend(chain.Coins{})
	}
}

func TestBountyPoolLifecycleQuorumSlashingAndReclaim(cur realm, t *testing.T) {
	resetForTest()

	// Odd 1,000,001 ugnot across 3 slots -> 333,333 / 333,333 / 333,335 (zero rounding dust)
	revs := rev1Addr.String() + "," + rev2Addr.String() + "," + rev3Addr.String()
	testing.SetRealm(testing.NewUserRealm(sponsorAddr))
	fundSend(sponsorAddr, 1000001)
	bountyID := PostBounty(
		cross(cur),
		"Fix AVL Iterator Cursor Edge Case",
		"https://github.com/cocvn157/bounty-pool/issues/1",
		revs,
		2,
		3,
		50001, // odd claim bond to test 50/50 split zero-dust
		20,    // claimTTLBlocks
		100,   // bountyTTLBlocks
	)

	b := mustGetBounty(bountyID)
	var rewardSum int64
	for i := 0; i < len(b.Slots); i++ {
		rewardSum += b.Slots[i].RewardUgnot
	}
	if rewardSum != 1000001 {
		t.Fatalf("expected zero-dust slot sum 1000001, got %d", rewardSum)
	}
	if b.Slots[0].RewardUgnot != 333333 || b.Slots[2].RewardUgnot != 333335 {
		t.Fatalf("unexpected slot rewards: %d / %d / %d", b.Slots[0].RewardUgnot, b.Slots[1].RewardUgnot, b.Slots[2].RewardUgnot)
	}

	// Sponsor and reviewers cannot claim slots
	testing.SetRealm(testing.NewUserRealm(sponsorAddr))
	fundSend(sponsorAddr, 50001)
	assertPanics(t, "sponsor claim own bounty", func() {
		ClaimBounty(cross(cur), bountyID, 1)
	})
	testing.SetRealm(testing.NewUserRealm(rev1Addr))
	fundSend(rev1Addr, 50001)
	assertPanics(t, "reviewer claim bounty", func() {
		ClaimBounty(cross(cur), bountyID, 1)
	})

	// Underfunded claim bond fails
	testing.SetRealm(testing.NewUserRealm(hunter1Addr))
	fundSend(hunter1Addr, 50000)
	assertPanics(t, "underfunded claim bond", func() {
		ClaimBounty(cross(cur), bountyID, 1)
	})

	// Slot 1: hunter1 claims -> submits work -> reviewer quorum APPROVES -> hunter1 claims reward + bond
	testing.SetRealm(testing.NewUserRealm(hunter1Addr))
	fundSend(hunter1Addr, 50001)
	deadline1 := ClaimBounty(cross(cur), bountyID, 1)
	if deadline1 != runtime.ChainHeight()+20 {
		t.Fatalf("unexpected claim deadline1: %d", deadline1)
	}

	// Exclusive lock: hunter2 cannot claim already-claimed slot 1
	testing.SetRealm(testing.NewUserRealm(hunter2Addr))
	fundSend(hunter2Addr, 50001)
	assertPanics(t, "claim already locked slot 1", func() {
		ClaimBounty(cross(cur), bountyID, 1)
	})

	// Non-hunter cannot submit work for slot 1
	h1 := ComputeWorkDigest(hunter1Addr.String(), bountyID, 1, "https://github.com/cocvn157/bounty-pool/pull/10", "Fix AVL cursor")
	testing.SetRealm(testing.NewUserRealm(hunter2Addr))
	fundSend(hunter2Addr, 0)
	assertPanics(t, "non-hunter SubmitWork", func() {
		SubmitWork(cross(cur), bountyID, 1, h1, "https://github.com/cocvn157/bounty-pool/pull/10")
	})

	// Valid SubmitWork by hunter1
	testing.SetRealm(testing.NewUserRealm(hunter1Addr))
	fundSend(hunter1Addr, 0)
	SubmitWork(cross(cur), bountyID, 1, h1, "https://github.com/cocvn157/bounty-pool/pull/10")

	// Non-reviewer cannot vote; duplicate reviewer vote blocked
	testing.SetRealm(testing.NewUserRealm(sponsorAddr))
	fundSend(sponsorAddr, 0)
	assertPanics(t, "non-reviewer VoteReview", func() {
		VoteReview(cross(cur), bountyID, 1, true, "Not a reviewer")
	})

	testing.SetRealm(testing.NewUserRealm(rev1Addr))
	fundSend(rev1Addr, 0)
	v1 := VoteReview(cross(cur), bountyID, 1, true, "Tests pass deterministically")
	if v1 != "VOTED" {
		t.Fatalf("expected VOTED, got %s", v1)
	}
	assertPanics(t, "duplicate reviewer vote", func() {
		VoteReview(cross(cur), bountyID, 1, true, "Double vote")
	})

	testing.SetRealm(testing.NewUserRealm(rev2Addr))
	fundSend(rev2Addr, 0)
	v2 := VoteReview(cross(cur), bountyID, 1, true, "Verified PR commit and benchmarks")
	if v2 != "APPROVED" {
		t.Fatalf("expected APPROVED, got %s", v2)
	}

	// Hunter1 receives slot1 reward (333333) + claim bond refund (50001) = 383334
	if got := GetClaimable(bountyID, hunter1Addr.String()); got != 383334 {
		t.Fatalf("expected hunter1 claimable 383334, got %d", got)
	}
	h1Before := banker.NewReadonlyBanker().GetCoin(hunter1Addr, "ugnot")
	testing.SetRealm(testing.NewUserRealm(hunter1Addr))
	fundSend(hunter1Addr, 0)
	paid1 := ClaimPayout(cross(cur), bountyID)
	if paid1 != 383334 {
		t.Fatalf("expected ClaimPayout 383334, got %d", paid1)
	}
	h1After := banker.NewReadonlyBanker().GetCoin(hunter1Addr, "ugnot")
	if h1After-h1Before != 383334 {
		t.Fatalf("expected balance delta +383334, got %d", h1After-h1Before)
	}
	assertPanics(t, "double ClaimPayout", func() {
		ClaimPayout(cross(cur), bountyID)
	})

	// Slot 2: hunter2 claims -> submits work -> reviewer quorum REJECTS -> bond slashed, slot reopens cleanly
	testing.SetRealm(testing.NewUserRealm(hunter2Addr))
	fundSend(hunter2Addr, 50001)
	ClaimBounty(cross(cur), bountyID, 2)
	fundSend(hunter2Addr, 0)
	h2 := ComputeWorkDigest(hunter2Addr.String(), bountyID, 2, "https://github.com/cocvn157/bounty-pool/pull/11", "Incomplete PR")
	SubmitWork(cross(cur), bountyID, 2, h2, "https://github.com/cocvn157/bounty-pool/pull/11")

	testing.SetRealm(testing.NewUserRealm(rev1Addr))
	fundSend(rev1Addr, 0)
	VoteReview(cross(cur), bountyID, 2, false, "Fails boundary test")
	testing.SetRealm(testing.NewUserRealm(rev3Addr))
	fundSend(rev3Addr, 0)
	rej := VoteReview(cross(cur), bountyID, 2, false, "Confirmed failing boundary case")
	if rej != "REOPENED" {
		t.Fatalf("expected REOPENED on reject quorum, got %s", rej)
	}

	if b.Slots[1].Status != SlotOpen || b.Slots[1].SlashCount != 1 {
		t.Fatalf("expected slot 2 reopened with slashCount=1, got %s (%d)", b.Slots[1].Status, b.Slots[1].SlashCount)
	}
	// Bond 50001 slashed: 25000 sponsor comp + 25001 treasury slash
	if got := GetClaimable(bountyID, sponsorAddr.String()); got != 25000 {
		t.Fatalf("expected sponsor comp 25000, got %d", got)
	}

	// Slot 2 reopened: hunter1 claims it -> lets TTL expire -> ExpireStaleClaim slashes bond and reopens slot 2
	testing.SetRealm(testing.NewUserRealm(hunter1Addr))
	fundSend(hunter1Addr, 50001)
	ClaimBounty(cross(cur), bountyID, 2)

	// Premature ExpireStaleClaim reverts
	fundSend(hunter1Addr, 0)
	assertPanics(t, "premature ExpireStaleClaim", func() {
		ExpireStaleClaim(cross(cur), bountyID, 2)
	})

	testing.SkipHeights(21)
	// Hunter1 cannot submit work after claim TTL expired
	testing.SetRealm(testing.NewUserRealm(hunter1Addr))
	fundSend(hunter1Addr, 0)
	assertPanics(t, "late SubmitWork after claim TTL", func() {
		SubmitWork(cross(cur), bountyID, 2, h1, "https://github.com/cocvn157/bounty-pool/pull/12")
	})

	// Permissionless ExpireStaleClaim by hunter2 slashes hunter1's 50001 bond and reopens slot 2
	testing.SetRealm(testing.NewUserRealm(hunter2Addr))
	fundSend(hunter2Addr, 0)
	slashed2 := ExpireStaleClaim(cross(cur), bountyID, 2)
	if slashed2 != 50001 {
		t.Fatalf("expected slashed 50001, got %d", slashed2)
	}
	if b.Slots[1].Status != SlotOpen || b.Slots[1].SlashCount != 2 {
		t.Fatalf("expected slot 2 reopened with slashCount=2, got %s (%d)", b.Slots[1].Status, b.Slots[1].SlashCount)
	}
	if b.SlashedTotalUgnot != 100002 || b.SlashedUgnot != 50002 {
		t.Fatalf("unexpected slash accounting: total=%d treasury=%d", b.SlashedTotalUgnot, b.SlashedUgnot)
	}

	// Advance past bountyTTLBlocks (100) -> Sponsor calls ReclaimExpired -> reclaims OPEN slots 2 & 3 (333333 + 333335 = 666668)
	// Premature ReclaimExpired check not needed since we test after 100 blocks, let's check both
	testing.SetRealm(testing.NewUserRealm(sponsorAddr))
	fundSend(sponsorAddr, 0)
	assertPanics(t, "premature ReclaimExpired", func() {
		ReclaimExpired(cross(cur), bountyID)
	})

	testing.SkipHeights(85)
	// Non-sponsor cannot reclaim
	testing.SetRealm(testing.NewUserRealm(hunter2Addr))
	fundSend(hunter2Addr, 0)
	assertPanics(t, "non-sponsor ReclaimExpired", func() {
		ReclaimExpired(cross(cur), bountyID)
	})

	testing.SetRealm(testing.NewUserRealm(sponsorAddr))
	fundSend(sponsorAddr, 0)
	reclaimed := ReclaimExpired(cross(cur), bountyID)
	if reclaimed != 666668 {
		t.Fatalf("expected reclaimed 666668, got %d", reclaimed)
	}
	// Sponsor claimable = 25000 + 25000 + 666668 = 716668
	sPaid := ClaimPayout(cross(cur), bountyID)
	if sPaid != 716668 {
		t.Fatalf("expected sponsor ClaimPayout 716668, got %d", sPaid)
	}

	// Strict conservation check:
	// Deposited = 1000001 + 50001 + 50001 + 50001 = 1150004
	// Claimed = 383334 + 716668 = 1100002
	// Slashed = 50002, Locked = 0, Claimable = 0 -> 1100002 + 50002 == 1150004!
	assertBountyConservation(b)
	if b.DepositedUgnot != 1150004 || b.ClaimedUgnot != 1100002 || b.SlashedUgnot != 50002 || b.SlashedTotalUgnot != 100002 || b.LockedUgnot != 0 || b.ClaimableUgnot != 0 {
		t.Fatalf("unexpected final conservation state: %+v", b)
	}

	// CodeRealm MITM boundary check
	testing.SetRealm(testing.NewCodeRealm("gno.land/r/evil/mitm"))
	testing.SetOriginSend(chain.Coins{})
	assertPanics(t, "CodeRealm ClaimPayout", func() {
		ClaimPayout(cross(cur), bountyID)
	})

	// Render and JSON checks
	homeMd := Render("")
	if !strings.Contains(homeMd, "BountyPool") || !strings.Contains(homeMd, "COMPLETED") {
		t.Fatalf("Render('') missing expected output: %s", homeMd)
	}
	bountyMd := Render("bounty/1")
	if !strings.Contains(bountyMd, "APPROVED") || !strings.Contains(bountyMd, "RECLAIMED") {
		t.Fatalf("Render('bounty/1') missing slot statuses")
	}
	if !strings.Contains(Render("audit"), "CLAIM_EXPIRED_SLASHED") {
		t.Fatalf("Render('audit') missing CLAIM_EXPIRED_SLASHED event")
	}
	if !strings.Contains(Render("safety"), "Zero-Dust") {
		t.Fatalf("Render('safety') missing safety documentation")
	}
	jsonOut := GetBountyJSON(bountyID)
	if !strings.Contains(jsonOut, `"slashedTotalUgnot":100002`) || !strings.Contains(jsonOut, `"claimedUgnot":1100002`) {
		t.Fatalf("unexpected GetBountyJSON: %s", jsonOut)
	}
	statsOut := GetPoolStatsJSON()
	if !strings.Contains(statsOut, `"bountyCount":1`) {
		t.Fatalf("unexpected GetPoolStatsJSON: %s", statsOut)
	}
}

func TestPostBountyValidationAndActiveClaimProtectedOnReclaim(cur realm, t *testing.T) {
	resetForTest()

	revs := rev1Addr.String() + "," + rev2Addr.String()
	testing.SetRealm(testing.NewUserRealm(sponsorAddr))
	fundSend(sponsorAddr, 200000)

	// Non-majority quorum (1 of 2) must panic
	assertPanics(t, "non-majority quorum", func() {
		PostBounty(cross(cur), "Weak Quorum", "https://example.com/spec", revs, 1, 1, 20000, 10, 50)
	})

	// bountyTTL < claimTTL must panic
	assertPanics(t, "bountyTTL < claimTTL", func() {
		PostBounty(cross(cur), "Bad TTL", "https://example.com/spec", revs, 2, 1, 20000, 20, 10)
	})

	// Valid single-slot bounty
	revs3 := rev1Addr.String() + "," + rev2Addr.String() + "," + rev3Addr.String()
	testing.SetRealm(testing.NewUserRealm(sponsorAddr))
	fundSend(sponsorAddr, 200000)
	bid := PostBounty(cross(cur), "Single Slot Audit Bounty", "https://github.com/cocvn157/bounty-pool", revs3, 2, 1, 30000, 10, 20)

	// Hunter claims at height H, then bounty expires at H+20 while slot is SUBMITTED
	testing.SetRealm(testing.NewUserRealm(hunter1Addr))
	fundSend(hunter1Addr, 30000)
	ClaimBounty(cross(cur), bid, 1)
	fundSend(hunter1Addr, 0)
	testing.SkipHeights(5)
	h := ComputeWorkDigest(hunter1Addr.String(), bid, 1, "https://github.com/cocvn157/bounty-pool/pull/1", "Audit report")
	SubmitWork(cross(cur), bid, 1, h, "https://github.com/cocvn157/bounty-pool/pull/1")

	testing.SkipHeights(20) // past bountyTTLBlocks (20), while slot is SUBMITTED
	testing.SetRealm(testing.NewUserRealm(sponsorAddr))
	fundSend(sponsorAddr, 0)
	assertPanics(t, "ReclaimExpired while slot is SUBMITTED", func() {
		ReclaimExpired(cross(cur), bid)
	})

	// Reviewers can still approve the submitted work and hunter collects 230,000 ugnot
	testing.SetRealm(testing.NewUserRealm(rev1Addr))
	fundSend(rev1Addr, 0)
	VoteReview(cross(cur), bid, 1, true, "LGTM")
	testing.SetRealm(testing.NewUserRealm(rev2Addr))
	fundSend(rev2Addr, 0)
	if out := VoteReview(cross(cur), bid, 1, true, "Approved"); out != "APPROVED" {
		t.Fatalf("expected APPROVED, got %s", out)
	}
	if got := GetClaimable(bid, hunter1Addr.String()); got != 230000 {
		t.Fatalf("expected 230000 claimable, got %d", got)
	}
}
