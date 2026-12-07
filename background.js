// background.js (MV3)

const DOMAIN_RULES_KEY = "domainRules";
const DEFAULT_SHADE = 2;

function normalizeHostname(hostname) {
  if (!hostname) return "";
  return hostname.toLowerCase().replace(/^www\./, "");
}

function findDomainRule(hostname, rules) {
  const host = normalizeHostname(hostname);
  if (!host || !Array.isArray(rules)) return null;

  // 优先精确匹配，其次匹配父域名（如 a.b.com 命中 b.com）
  let matched = null;
  for (const rule of rules) {
    const domain = normalizeHostname(rule.domain);
    if (!domain) continue;

    if (host === domain || host.endsWith(`.${domain}`)) {
      if (!matched || domain.length > matched.domain.length) {
        matched = rule;
      }
    }
  }

  return matched;
}

function getStoredConfig(callback) {
  chrome.storage.local.get([DOMAIN_RULES_KEY, "shadeValue"], (result) => {
    callback({
      rules: Array.isArray(result[DOMAIN_RULES_KEY])
        ? result[DOMAIN_RULES_KEY]
        : [],
      shadeValue: result.shadeValue ?? DEFAULT_SHADE,
    });
  });
}

function resolveShadeValue(hostname, callback) {
  getStoredConfig(({ rules, shadeValue }) => {
    const matched = findDomainRule(hostname, rules);
    // 有域名规则用规则；否则用全局默认（与临时亮度无关）
    callback(matched ? matched.brightness : shadeValue);
  });
}

function notifyTabShade(tabId, value) {
  chrome.tabs.sendMessage(
    tabId,
    {
      greeting: "formBackground",
      data: value,
    },
    () => {
      // 忽略无法注入内容脚本的页面错误
      void chrome.runtime.lastError;
    }
  );
}

// 域名规则变更：只影响命中（或曾命中）的标签页
// 规则删除后：曾命中页面恢复为非规则域名默认亮度
function applyDomainRulesToMatchedTabs(rules, previousRules) {
  chrome.storage.local.get(["shadeValue"], (result) => {
    const fallback = result.shadeValue ?? DEFAULT_SHADE;

    chrome.tabs.query({}, (tabs) => {
      for (const tab of tabs) {
        if (!tab.id || !tab.url) continue;

        let hostname = "";
        try {
          hostname = new URL(tab.url).hostname;
        } catch (error) {
          continue;
        }

        const matched = findDomainRule(hostname, rules);
        const previouslyMatched = findDomainRule(
          hostname,
          previousRules || []
        );

        if (matched) {
          notifyTabShade(tab.id, matched.brightness);
        } else if (previouslyMatched) {
          notifyTabShade(tab.id, fallback);
        }
      }
    });
  });
}

// 存储变更时统一同步，避免 popup 关闭导致消息丢失
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !changes[DOMAIN_RULES_KEY]) return;

  const rules = Array.isArray(changes[DOMAIN_RULES_KEY].newValue)
    ? changes[DOMAIN_RULES_KEY].newValue
    : [];
  const previousRules = Array.isArray(changes[DOMAIN_RULES_KEY].oldValue)
    ? changes[DOMAIN_RULES_KEY].oldValue
    : [];

  applyDomainRulesToMatchedTabs(rules, previousRules);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "getShadeValue") {
    const hostname =
      message.hostname ||
      (sender.tab?.url ? new URL(sender.tab.url).hostname : "");

    resolveShadeValue(hostname, (shadeValue) => {
      sendResponse({ shadeValue });
    });

    return true;
  }

  // 内容脚本在规则变更后自检：是否需要应用新亮度/默认亮度
  if (message.type === "resolveDomainRuleChange") {
    const hostname = message.hostname || "";
    const rules = Array.isArray(message.rules) ? message.rules : [];
    const previousRules = Array.isArray(message.previousRules)
      ? message.previousRules
      : [];

    const matched = findDomainRule(hostname, rules);
    const previouslyMatched = findDomainRule(hostname, previousRules);

    if (matched) {
      sendResponse({
        shouldApply: true,
        shadeValue: matched.brightness,
      });
      return true;
    }

    if (previouslyMatched) {
      chrome.storage.local.get(["shadeValue"], (result) => {
        sendResponse({
          shouldApply: true,
          shadeValue: result.shadeValue ?? DEFAULT_SHADE,
        });
      });
      return true;
    }

    sendResponse({ shouldApply: false });
    return true;
  }

  if (message.type === "domainRulesUpdated") {
    const rules = Array.isArray(message.rules) ? message.rules : [];
    const previousRules = Array.isArray(message.previousRules)
      ? message.previousRules
      : [];

    applyDomainRulesToMatchedTabs(rules, previousRules);
    sendResponse({ ok: true });
    return true;
  }

  // 当前页调亮度：仅当命中域名规则时同步该规则，不改全局默认
  if (message.type === "syncRuleBrightnessFromPage") {
    const hostname =
      message.hostname ||
      (sender.tab?.url ? new URL(sender.tab.url).hostname : "");
    const newValue = Number(message.value);

    getStoredConfig(({ rules }) => {
      const matched = findDomainRule(hostname, rules);

      if (!matched) {
        sendResponse({ synced: false });
        return;
      }

      const nextRules = rules.map((rule) =>
        rule.id === matched.id
          ? { ...rule, brightness: newValue }
          : rule
      );

      // 仅写存储；由 storage.onChanged 统一通知各 tab
      chrome.storage.local.set({ [DOMAIN_RULES_KEY]: nextRules }, () => {
        sendResponse({ synced: true, rules: nextRules });
      });
    });

    return true;
  }
});
