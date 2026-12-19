// The blind comparison of two artifacts: they are paired into anonymous slots whose left/right order
// is decided by a seed (random, but stable across a refresh, so the same pair never reshuffles). The
// visible slot labels never contain the group name, so neither the file name nor the interface can
// leak which side came from which group. The reviewer records only "left", "right", or "tie", and the
// group is revealed only after submission, at which point the choice maps back to the actual group.
import { createHash } from "node:crypto";

/** A group whose membership must stay hidden until the reveal. */
export interface GroupedArtifact {
	/** The opaque identity of the artifact; the group label is kept separate from what is shown. */
	artifactId: string;
	group: string;
}

/** One blind pairing: two anonymous slots, the group hidden, the choice not yet revealed. */
export interface BlindPairing {
	pairId: string;
	/** The anonymous slot labels shown to the reviewer; neither contains a group name. */
	leftLabel: string;
	rightLabel: string;
	/** The seed that fixed the slot order; the same seed always yields the same order. */
	seed: number;
	/** Which artifact (by opaque id) sits on each side; the group is not shown. */
	leftArtifact: string;
	rightArtifact: string;
	/** The group label per side, revealed only after submit. */
	leftGroup: string;
	rightGroup: string;
	/** The reviewer's raw choice: "left", "right", or "tie". */
	choice: "left" | "right" | "tie";
	/** True once the groups have been revealed to the reviewer. */
	revealed: boolean;
}

/** The reviewer's choice, recorded before any reveal. */
export type BlindChoice = "left" | "right" | "tie";

/** A stable, seed-derived 0/1 that fixes which side goes left; the same seed always gives the same answer. */
function orderBit(seed: number, salt: string): 0 | 1 {
	const digest = createHash("sha256").update(`${seed}:${salt}`).digest();
	return (digest[0] & 1) as 0 | 1;
}

/**
 * Pair two grouped artifacts into anonymous slots. The left/right order is fixed by the seed (stable
 * across a refresh), and the visible slot labels are opaque ("side-a"/"side-b"), never a group name.
 */
export function makeBlindPairing(a: GroupedArtifact, b: GroupedArtifact, seed: number): BlindPairing {
	const leftFirst = orderBit(seed, a.artifactId + b.artifactId) === 0;
	const left = leftFirst ? a : b;
	const right = leftFirst ? b : a;
	return {
		pairId: createHash("sha256").update(`${a.artifactId}|${b.artifactId}|${seed}`).digest("hex").slice(0, 12),
		leftLabel: "side-a",
		rightLabel: "side-b",
		seed,
		leftArtifact: left.artifactId,
		rightArtifact: right.artifactId,
		leftGroup: left.group,
		rightGroup: right.group,
		choice: "tie",
		revealed: false,
	};
}

/** Record the reviewer's choice; the groups stay hidden until reveal. */
export function recordChoice(pairing: BlindPairing, choice: BlindChoice): BlindPairing {
	return { ...pairing, choice };
}

/** Reveal the groups and map the choice back to the actual group the reviewer preferred. */
export function reveal(pairing: BlindPairing): { revealed: BlindPairing; preferredGroup?: string } {
	const revealedPairing = { ...pairing, revealed: true };
	if (pairing.choice === "tie") return { revealed: revealedPairing };
	const preferredGroup = pairing.choice === "left" ? pairing.leftGroup : pairing.rightGroup;
	return { revealed: revealedPairing, preferredGroup };
}

/** True when the anonymous labels and the pairing's visible fields leak no group name. */
export function leaksGroup(pairing: BlindPairing, hidden: (left: boolean) => string[]): boolean {
	const visible = [pairing.leftLabel, pairing.rightLabel, pairing.leftArtifact, pairing.rightArtifact];
	for (const group of [...hidden(true), ...hidden(false)]) {
		if (visible.some((field) => field.includes(group))) return true;
	}
	return false;
}
