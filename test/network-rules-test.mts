// Two-layer rules: each of the four combinations, host/port matching, normalisation and persistence.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
	decide,
	DEFAULT_GLOBAL_ALLOW,
	defaultRules,
	NetworkRules,
	normalizeHost,
	normalizeRule,
	parseTarget,
	validate,
	type RuleSet,
} from "../server/network/network-rules.mts";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-network-rules-"));
const file = path.join(dir, "rules.json");

try {
	const empty: RuleSet = { global: [], containers: {} };

	// --- the four combinations ---------------------------------------------------------------
	const allowGlobal: RuleSet = { global: [{ host: "registry.npmjs.org", allow: true }], containers: {} };
	assert.deepEqual(decide(allowGlobal, "dev", "registry.npmjs.org"), {
		allowed: true,
		reason: "全局允许规则命中",
		source: "global-allow",
	});

	const globalAllowContainerDeny: RuleSet = {
		global: [{ host: "registry.npmjs.org", allow: true }],
		containers: { dev: [{ host: "registry.npmjs.org", allow: false }] },
	};
	assert.deepEqual(decide(globalAllowContainerDeny, "dev", "registry.npmjs.org"), {
		allowed: false,
		reason: "当前容器禁止规则命中",
		source: "container-deny",
	});
	assert.equal(decide(globalAllowContainerDeny, "other", "registry.npmjs.org").allowed, true, "other containers keep the global allow");

	const containerOnlyAllow: RuleSet = { global: [], containers: { dev: [{ host: "pypi.org", allow: true }] } };
	assert.equal(decide(containerOnlyAllow, "dev", "pypi.org").source, "container-allow");
	assert.equal(decide(containerOnlyAllow, "other", "pypi.org").allowed, false, "a container allow never leaks to others");

	const globalDenyContainerAllow: RuleSet = {
		global: [{ host: "example.com", allow: false }],
		containers: { dev: [{ host: "example.com", allow: true }] },
	};
	assert.deepEqual(decide(globalDenyContainerAllow, "dev", "example.com"), {
		allowed: false,
		reason: "全局禁止规则命中",
		source: "global-deny",
	});

	assert.deepEqual(decide(empty, "dev", "anything.example"), {
		allowed: false,
		reason: "没有任何允许规则，默认拒绝",
		source: "no-match",
	});

	// --- host and port matching --------------------------------------------------------------
	const ported: RuleSet = {
		global: [
			{ host: "10.252.221.218", port: 18006, allow: true },
			{ host: "example.com", allow: true },
		],
		containers: {},
	};
	assert.equal(decide(ported, "dev", "10.252.221.218:18006").allowed, true, "ip with port matches");
	assert.equal(decide(ported, "dev", "10.252.221.218:18007").allowed, false, "a different port does not match");
	assert.equal(decide(ported, "dev", "10.252.221.218").allowed, false, "a portless target does not match a port rule");
	assert.equal(decide(ported, "dev", "example.com:443").allowed, true, "a portless rule covers every port");

	const denyPort: RuleSet = { global: [{ host: "example.com", allow: true }, { host: "example.com", port: 8080, allow: false }], containers: {} };
	assert.equal(decide(denyPort, "dev", "example.com:8080").allowed, false, "a narrow deny beats a broad allow");
	assert.equal(decide(denyPort, "dev", "example.com:8081").allowed, true);

	// --- normalisation -----------------------------------------------------------------------
	assert.equal(normalizeHost("Example.COM."), "example.com");
	assert.equal(normalizeHost("[::1]"), "::1");
	assert.equal(parseTarget("example.com").host, "example.com");
	assert.deepEqual(parseTarget("[::1]:8080"), { host: "::1", port: 8080 });
	assert.deepEqual(parseTarget("example.com:443"), { host: "example.com", port: 443 });
	assert.equal(decide({ global: [{ host: "EXAMPLE.com", allow: true }], containers: {} }, "dev", "example.COM.").allowed, true, "case and trailing dot do not matter");

	// --- refusals ----------------------------------------------------------------------------
	assert.throws(() => normalizeHost(""), /缺少主机名|不合法/);
	assert.throws(() => normalizeHost("bad host"), /不合法/);
	assert.throws(() => normalizeRule({ host: "example.com", port: 0, allow: true }), /端口/);
	assert.throws(() => normalizeRule({ host: "example.com", port: 70_000, allow: true }), /端口/);
	assert.throws(() => parseTarget("example.com:abc"), /端口/);
	assert.throws(() => validate({ global: "nope" } as unknown as RuleSet), /数组/);
	assert.throws(() => validate({ global: [], containers: { dev: "nope" } } as unknown as RuleSet), /数组/);

	// --- persistence -------------------------------------------------------------------------
	const store = new NetworkRules(file);
	assert.deepEqual(store.load(), defaultRules(), "a fresh install starts from the default rules");
	store.save({ global: [{ host: "Registry.NPMJS.org", allow: true }], containers: { dev: [{ host: "pypi.org", port: 443, allow: false }] } });
	const reloaded = store.load();
	assert.deepEqual(reloaded.global, [{ host: "registry.npmjs.org", allow: true }], "rules are normalised on save");
	assert.equal(store.decide("dev", "pypi.org:443").allowed, false);
	assert.equal(store.decide("dev", "pypi.org:80").source, "no-match");
	fs.writeFileSync(file, "{ not json");
	assert.throws(() => store.load(), /规则文件损坏/, "a broken file is reported, never silently emptied");

	// --- defaults ----------------------------------------------------------------------------
	const defaults = defaultRules();
	for (const allowed of [
		"10.252.221.218:18006",
		"registry.npmjs.org",
		"registry.npmmirror.com",
		"pypi.org",
		"files.pythonhosted.org",
		"github.com",
		"codeload.github.com",
		"raw.githubusercontent.com",
		"pi-fetch",
	]) {
		assert.equal(decide(defaults, "dev", allowed).allowed, true, `${allowed} is allowed by default`);
	}
	assert.equal(DEFAULT_GLOBAL_ALLOW.length, 9, "the default allow list is exactly the agreed services");
	for (const denied of ["127.0.0.1:4781", "localhost:4781", "host.docker.internal:4781"]) {
		assert.equal(decide(defaults, "dev", denied).allowed, false, `${denied} is denied by default`);
	}
	assert.equal(decide(defaults, "dev", "10.252.221.218:18007").allowed, false, "other ports on the model host are not default-allowed");
	assert.equal(decide(defaults, "dev", "evil.example.com").allowed, false, "unlisted hosts are denied");
	// A container may not widen a default deny.
	const widened = { global: defaults.global, containers: { dev: [{ host: "127.0.0.1", port: 4781, allow: true }] } };
	assert.equal(decide(widened, "dev", "127.0.0.1:4781").allowed, false, "loopback stays denied even with a container allow");
	assert.doesNotThrow(() => validate(defaults), "defaults are valid");

	console.log("PASS network rules: four combinations, host/port, normalisation, persistence, defaults");
} finally {
	fs.rmSync(dir, { recursive: true, force: true });
}
process.exit(0);