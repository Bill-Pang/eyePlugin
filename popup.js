document.addEventListener("DOMContentLoaded", () => {
  const brightness = document.querySelector(".brightness");
  const brightnessInpt = document.querySelector("#brightnessInpt");
  const domainInput = document.querySelector("#domainInput");
  const ruleBrightnessInput = document.querySelector("#ruleBrightnessInput");
  const ruleBrightnessText = document.querySelector("#ruleBrightnessText");
  const addRuleBtn = document.querySelector("#addRuleBtn");
  const ruleList = document.querySelector("#ruleList");
  const emptyTip = document.querySelector("#emptyTip");

  const DOMAIN_RULES_KEY = "domainRules";

  function normalizeDomain(input) {
    if (!input) return "";

    let value = input.trim().toLowerCase();
    value = value.replace(/^https?:\/\//, "");
    value = value.split("/")[0];
    value = value.split("?")[0];
    value = value.split("#")[0];
    value = value.replace(/:\d+$/, "");
    value = value.replace(/^www\./, "");

    return value;
  }

  function isValidDomain(domain) {
    if (!domain) return false;
    // 简单校验：允许域名或 localhost
    if (domain === "localhost") return true;
    return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain);
  }

  function getDomainRules(callback) {
    chrome.storage.local.get([DOMAIN_RULES_KEY], (result) => {
      const rules = Array.isArray(result[DOMAIN_RULES_KEY])
        ? result[DOMAIN_RULES_KEY]
        : [];
      callback(rules);
    });
  }

  function saveDomainRules(rules, callback) {
    chrome.storage.local.set({ [DOMAIN_RULES_KEY]: rules }, () => {
      if (callback) callback();
    });
  }

  function renderRuleList(rules) {
    ruleList.innerHTML = "";

    if (!rules.length) {
      emptyTip.style.display = "block";
      return;
    }

    emptyTip.style.display = "none";

    rules.forEach((rule) => {
      const li = document.createElement("li");
      li.className = "rule-item";
      li.innerHTML = `
        <div class="rule-info">
          <span class="domain">${rule.domain}</span>
          <span class="value">亮度 ${rule.brightness}</span>
        </div>
        <button type="button" class="delete-btn" data-id="${rule.id}">删除</button>
      `;
      ruleList.appendChild(li);
    });
  }

  function loadRuleList() {
    getDomainRules(renderRuleList);
  }

  function getShadeValue() {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (!tab?.id) return;

      chrome.tabs.sendMessage(
        tab.id,
        { greeting: "getShadeValue" },
        (response) => {
          // 内容脚本可能尚未注入（如 chrome:// 页面）
          if (chrome.runtime.lastError) {
            chrome.storage.local.get(["shadeValue"], (result) => {
              const value = result.shadeValue ?? 2;
              brightness.textContent = value;
              brightnessInpt.value = value;
            });
            return;
          }

          const value = response?.data ?? 2;
          brightness.textContent = value;
          brightnessInpt.value = value;
        }
      );
    });
  }

  brightnessInpt.addEventListener("input", (e) => {
    const newValue = e.target.value;
    brightness.textContent = newValue;

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (!tab?.id) return;

      chrome.tabs.sendMessage(
        tab.id,
        { greeting: "eyePlugin", data: newValue },
        (response) => {
          if (chrome.runtime.lastError) return;

          const confirmedValue = response?.data ?? newValue;
          brightness.textContent = confirmedValue;
          brightnessInpt.value = confirmedValue;
        }
      );
    });
  });

  ruleBrightnessInput.addEventListener("input", (e) => {
    ruleBrightnessText.textContent = e.target.value;
  });

  addRuleBtn.addEventListener("click", () => {
    const domain = normalizeDomain(domainInput.value);
    const brightnessValue = Number(ruleBrightnessInput.value);

    if (!isValidDomain(domain)) {
      alert("请输入有效域名，例如 github.com");
      return;
    }

    getDomainRules((rules) => {
      const existingIndex = rules.findIndex((item) => item.domain === domain);
      const nextRule = {
        id: existingIndex >= 0 ? rules[existingIndex].id : `${Date.now()}`,
        domain,
        brightness: brightnessValue,
      };

      const nextRules =
        existingIndex >= 0
          ? rules.map((item, index) =>
              index === existingIndex ? nextRule : item
            )
          : [...rules, nextRule];

      saveDomainRules(nextRules, () => {
        domainInput.value = "";
        ruleBrightnessInput.value = "2";
        ruleBrightnessText.textContent = "2";
        renderRuleList(nextRules);

        // 只通知命中域名的页面；不改全局默认，也不动无关页临时亮度
        chrome.runtime.sendMessage({
          type: "domainRulesUpdated",
          rules: nextRules,
          previousRules: rules,
        });
      });
    });
  });

  ruleList.addEventListener("click", (e) => {
    const target = e.target;
    if (!(target instanceof HTMLElement)) return;
    if (!target.classList.contains("delete-btn")) return;

    const id = target.dataset.id;
    if (!id) return;

    getDomainRules((rules) => {
      const nextRules = rules.filter((item) => item.id !== id);
      saveDomainRules(nextRules, () => {
        renderRuleList(nextRules);
        chrome.runtime.sendMessage({
          type: "domainRulesUpdated",
          rules: nextRules,
          previousRules: rules,
        });
      });
    });
  });

  // 当前页调亮度若同步了规则，及时刷新列表
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes[DOMAIN_RULES_KEY]) return;
    const nextRules = Array.isArray(changes[DOMAIN_RULES_KEY].newValue)
      ? changes[DOMAIN_RULES_KEY].newValue
      : [];
    renderRuleList(nextRules);
  });

  getShadeValue();
  loadRuleList();
});
