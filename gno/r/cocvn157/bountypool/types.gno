package bountypool

import (
	"strconv"
	"strings"
)

const (
	DenomUgnot        = "ugnot"
	MaxTitleLen       = 96
	MaxURILen         = 280
	MaxNoteLen        = 280
	MaxSlots          = 12
	MaxReviewers      = 9
	MaxClaimTTLBlocks = int64(500000)
	MaxBountyTTLBlks  = int64(1000000)
	BpsDenominator    = int64(10000)
	MaxInt64    int64 = 1<<63 - 1
)

type SlotStatus string

const (
	SlotOpen      SlotStatus = "OPEN"
	SlotClaimed   SlotStatus = "CLAIMED"
	SlotSubmitted SlotStatus = "SUBMITTED"
	SlotApproved  SlotStatus = "APPROVED"
	SlotReclaimed SlotStatus = "RECLAIMED"
)

type ReviewVote struct {
	Reviewer  address
	Approve   bool
	Rationale string
	Height    int64
}

type BountySlot struct {
	Index            int
	RewardUgnot      int64
	Status           SlotStatus
	Hunter           address
	ClaimBondLocked  int64
	ClaimedHeight    int64
	ClaimDeadlineBlk int64
	WorkHashHex      string
	DeliverableURI   string
	SubmittedHeight  int64
	ApproveVotes     int
	RejectVotes      int
	Votes            []ReviewVote
	ResolvedHeight   int64
	ResolutionNote   string
	SlashCount       int
	LastSlashReason  string
}

type Bounty struct {
	ID                uint64
	Title             string
	SpecURI           string
	Sponsor           address
	Reviewers         []address
	QuorumThreshold   int
	MaxSlots          int
	ClaimBondUgnot    int64
	ClaimTTLBlocks    int64
	BountyTTLBlocks   int64
	CreatedAtBlk      int64
	ExpiresAtBlk      int64
	TotalRewardUgnot  int64
	DepositedUgnot    int64
	LockedUgnot       int64
	ClaimableUgnot    int64
	ClaimedUgnot      int64
	SlashedUgnot      int64
	SlashedTotalUgnot int64
	ApprovedCount     int
	ReclaimedCount    int
	Slots             []*BountySlot
	ParticipantAddrs  []address
}

type AuditEntry struct {
	Seq         uint64
	Height      int64
	Action      string
	BountyID    uint64
	SlotIdx     int
	Actor       address
	AmountUgnot int64
	Note        string
	PrevDigest  string
	Digest      string
}

type PoolStats struct {
	ChainID                    string
	BlockHeight                int64
	BountyCount                int
	AuditCount                 int
	TotalDepositedUgnot        int64
	TotalLockedUgnot           int64
	TotalClaimableUgnot        int64
	TotalClaimedUgnot          int64
	TotalSlashedUgnot          int64
	TotalSlashedBondGrossUgnot int64
	LatestAuditDigest          string
}

func (b *Bounty) isComplete() bool {
	return b.ApprovedCount+b.ReclaimedCount == len(b.Slots)
}

func (b *Bounty) statusLabel(curHeight int64) string {
	if b.isComplete() {
		if b.ReclaimedCount == len(b.Slots) {
			return "RECLAIMED"
		}
		return "COMPLETED"
	}
	hasSubmitted := false
	hasClaimed := false
	for i := 0; i < len(b.Slots); i++ {
		if b.Slots[i].Status == SlotSubmitted {
			hasSubmitted = true
		} else if b.Slots[i].Status == SlotClaimed {
			hasClaimed = true
		}
	}
	if hasSubmitted {
		return "IN_REVIEW"
	}
	if hasClaimed {
		return "CLAIMED"
	}
	if curHeight > b.ExpiresAtBlk {
		return "EXPIRED"
	}
	return "OPEN"
}

func padUint64Key(id uint64) string {
	raw := strconv.FormatUint(id, 10)
	if len(raw) >= 20 {
		return raw
	}
	zeros := "00000000000000000000"
	return zeros[:20-len(raw)] + raw
}

func claimKey(bountyID uint64, addr address) string {
	return padUint64Key(bountyID) + ":" + addr.String()
}

func isValidHex64(s string) bool {
	if len(s) != 64 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		isDigit := c >= '0' && c <= '9'
		isHex := c >= 'a' && c <= 'f'
		if !isDigit && !isHex {
			return false
		}
	}
	return true
}

func safeAddInt64(a, b int64) int64 {
	if a < 0 || b < 0 {
		panic("negative ugnot amount not permitted")
	}
	if a > MaxInt64-b {
		panic("int64 overflow in ugnot accounting")
	}
	return a + b
}

func safeSubInt64(a, b int64) int64 {
	if b < 0 || a < b {
		panic("int64 underflow in ugnot accounting")
	}
	return a - b
}

// mulDivBps computes (amount * bps) / 10000 without int64 overflow.
func mulDivBps(amount, bps int64) int64 {
	require(amount >= 0 && bps >= 0 && bps <= BpsDenominator, "invalid bps input")
	q := amount / BpsDenominator
	r := amount % BpsDenominator
	return safeAddInt64(q*bps, (r*bps)/BpsDenominator)
}

func jsonEscape(s string) string {
	var sb strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		switch c {
		case '"':
			sb.WriteString(`\"`)
		case '\\':
			sb.WriteString(`\\`)
		case '\n':
			sb.WriteString(`\n`)
		case '\r':
			sb.WriteString(`\r`)
		case '\t':
			sb.WriteString(`\t`)
		default:
			if c < 0x20 {
				sb.WriteString(" ")
			} else {
				sb.WriteByte(c)
			}
		}
	}
	return sb.String()
}

func require(cond bool, msg string) {
	if !cond {
		panic(msg)
	}
}
