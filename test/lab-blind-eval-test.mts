// The blind comparison: two artifacts are paired into anonymous slots whose order is fixed by a seed
// (stable across a refresh), the visible labels never contain a group name, the reviewer records only
// a side or a tie, and the group is revealed only after submission, mapping back to the real group.
import assert from "node:assert/strict";
import { makeBlindPairing, recordChoice, reveal, leaksGroup } from "../server/lab-blind-eval.mts";

const baseline = { artifactId: "artifact-7f3a9c", group: "baseline" };
const treatment = { artifactId: "artifact-b2d41e", group: "treatment" };
const hidden = () => ["baseline", "treatment"];

// The pairing is anonymous: neither the slot labels nor the artifact ids contain a group name.
const pair = makeBlindPairing(baseline, treatment, 42);
assert.ok(!leaksGroup(pair, hidden), "the visible fields leak no group name");
assert.equal(pair.leftLabel, "side-a");
assert.equal(pair.rightLabel, "side-b");
assert.equal(pair.revealed, false, "the groups are hidden before a reveal");
// One side is baseline, the other treatment, in some order.
const groups = [pair.leftGroup, pair.rightGroup].sort();
assert.deepEqual(groups, ["baseline", "treatment"]);

// The same seed always yields the same order, so a refresh never reshuffles the pair.
const again = makeBlindPairing(baseline, treatment, 42);
assert.equal(again.leftArtifact, pair.leftArtifact, "the same seed keeps the same order");
assert.equal(again.rightArtifact, pair.rightArtifact);

// Different seeds produce both orders over enough pairs, so the assignment is not fixed to one side.
const orders = new Set<number>();
for (let seed = 0; seed < 24; seed++) orders.add(makeBlindPairing(baseline, treatment, seed).leftArtifact === baseline.artifactId ? 0 : 1);
assert.equal(orders.size, 2, "different seeds put both artifacts on the left across pairs");

// The reviewer records a side without a reveal; the choice maps back to the real group only on reveal.
const choseLeft = recordChoice(pair, "left");
assert.equal(choseLeft.revealed, false);
const revealedLeft = reveal(choseLeft);
assert.equal(revealedLeft.revealed.revealed, true);
assert.equal(revealedLeft.preferredGroup, pair.leftGroup, "choosing the left side maps to the left artifact's group");

// Choosing the right side maps to the right group.
const revealedRight = reveal(recordChoice(pair, "right"));
assert.equal(revealedRight.preferredGroup, pair.rightGroup);

// A tie reveals the groups but has no preferred group.
const tie = reveal(recordChoice(pair, "tie"));
assert.equal(tie.preferredGroup, undefined, "a tie prefers neither group");
assert.equal(tie.revealed.revealed, true);

console.log("PASS lab blind eval: anonymous pairing, seed-stable order, no group leak, choice maps to the real group only on reveal, tie prefers neither");
