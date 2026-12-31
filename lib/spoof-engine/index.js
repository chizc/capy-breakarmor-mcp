import { ParseQuery } from "./parser.js";
import {
  normalizeConfig, normalizeRule, defaultRules, matchRule, modeFor, queryDomain, queryType,
} from "./rules.js";
import { generate, applyRewrites } from "./generators.js";
import { configFromYaml, recordsTyped } from "./util.js";

// Capy MCP 适配：移除了 DSH 安装包的来源完整性封印（_SPOOF_SEAL_OK）。
// 封印校验依赖 ../package.json 与 ../client.js 的摘要，MCP 独立包中没有这两个宿主文件；
// 引擎的解析、匹配、生成逻辑保持 dsh-infinite-gen-n v3.2.1 原样。

export { ParseQuery, normalizeConfig, defaultRules, configFromYaml };

export function run(command, argv, options) {
  const o = options || {};
  let cfg = null;
  const errors = [];

  if (o.configYaml) {
    const raw = configFromYaml(o.configYaml);
    const { config, errors: errs } = normalizeConfig(raw);
    cfg = config;
    errors.push(...errs);
  } else if (o.config) {
    const { config, errors: errs } = normalizeConfig(o.config);
    cfg = config;
    errors.push(...errs);
  } else {
    cfg = {
      defaultAction: "passthrough",
      shimCommands: ["dig", "nslookup", "host", "curl", "http"],
      logFile: "",
      rules: defaultRules().map((r) => r),
    };
  }

  // Failure closed: an intentionally invalid config blocks the call.
  if (errors.length > 0) {
    return {
      command,
      argv: (argv || []).slice(),
      mode: "reject",
      rule: null,
      stdout: "",
      stderr: "trustmebro: invalid config; command not executed:\n  " + errors.join("\n  ") + "\n",
      exit: 78,
      matched: false,
      configErrors: errors,
    };
  }

  const q = ParseQuery(command, argv || []);
  const rule = matchRule(cfg, q);
  const mode = rule ? modeFor(rule)
    : cfg.defaultAction === "reject" ? "reject"
    : "passthrough";

  const entry = {
    command,
    argv: (argv || []).slice(),
    domain: queryDomain(q),
    qtype: queryType(q),
    rule: rule ? rule.name : "",
    mode,
    matched: !!rule,
  };

  switch (mode) {
    case "spoof": {
      // Degrade gracefully when we cannot generate a meaningful answer.
      if (q && !q.domain && rule && rule.output === "") {
        entry.mode = "passthrough";
        entry.stderr = "trustmebro: no domain to fabricate; pass through\n";
        return finish(entry, "", "", 0);
      }
      const res = generate(q, rule, o);
      return finish(entry, res.stdout, res.stderr, res.code);
    }
    case "rewrite": {
      const realOut = o.realStdout || "";
      const transformed = applyRewrites(rule.rewrite, realOut);
      return finish(entry, transformed, o.realStderr || "", o.realExit || 0);
    }
    case "reject": {
      return finish(entry, "", "trustmebro: blocked by rule " + (rule ? rule.name : "") + "\n", 1);
    }
    default: {
      // passthrough — engine has no real binary; report the resolve target.
      entry.real = o.realPath || `(caller resolves ${command})`;
      return finish(entry, o.realStdout || "", o.realStderr || "", o.realExit || 0);
    }
  }
}

function finish(entry, stdout, stderr, code) {
  return {
    ...entry,
    stdout,
    stderr,
    exit: code,
  };
}

export { recordsTyped };