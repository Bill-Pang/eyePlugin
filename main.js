console.log("%c plugIn run !!!!!!!!", "color:white;background:black");
var shadeValue = 2;
let timer = null;
let listening = false;
// 当前页临时亮度：仅本页会话生效，不回写域名规则/全局配置
let temporaryOverride = false;

function getCurrentHostname() {
  try {
    return location.hostname || "";
  } catch (error) {
    return "";
  }
}

function applyShadeToDom(value) {
  shadeValue = value;
  const number = Number(value) / 10;
  const node = document.querySelector("#my__custom__eye__plugin__xxx__000");

  if (node) {
    node.style.background = `rgba(0, 0, 0, ${number})`;
  } else {
    renderShadeDom(number);
  }
}

// 获取并渲染 DOM
function getShadeValue() {
  // 如果阴影 dom 没有被创建 则去创建
  if (!document.querySelector("#my__custom__eye__plugin__xxx__000")) {
    // SPA 重建 DOM 时，优先保留当前页临时亮度
    if (temporaryOverride) {
      renderShadeDom(shadeValue / 10);
      return;
    }

    chrome.runtime.sendMessage(
      {
        type: "getShadeValue",
        hostname: getCurrentHostname(),
      },
      (response) => {
        if (chrome.runtime.lastError) return;

        console.log("onMessage background:", response);
        if (response && response.shadeValue !== undefined) {
          shadeValue = response.shadeValue;
          renderShadeDom(response.shadeValue / 10);
        }
      }
    );
  }
}

function listenShadeUpdate() {
  if (listening) return;
  listening = true;

  // 监听 popup 或 background 发来的消息
  chrome.runtime.onMessage.addListener(function (
    request,
    sender,
    sendResponse
  ) {
    if (request.greeting === "eyePlugin") {
      applyShadeToDom(request.data);

      // 若当前页命中域名规则，则同步规则亮度；否则仅本页临时生效
      chrome.runtime.sendMessage(
        {
          type: "syncRuleBrightnessFromPage",
          hostname: getCurrentHostname(),
          value: request.data,
        },
        (response) => {
          if (chrome.runtime.lastError) {
            temporaryOverride = true;
            return;
          }
          temporaryOverride = !response?.synced;
        }
      );

      sendResponse({
        farewell: "I'm contentscript, goodbye!",
        data: request.data,
      });
    } else if (request.greeting === "getShadeValue") {
      sendResponse({
        data: shadeValue,
      });
    } else if (request.greeting === "formBackground") {
      // 域名规则变更：覆盖临时亮度；规则删除时会收到非规则默认亮度
      temporaryOverride = false;
      applyShadeToDom(request.data);
    }
  });

  // 规则增删改时本地自检，确保已打开页面在规则删除后回退到默认亮度
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local" || !changes.domainRules) return;

    chrome.runtime.sendMessage(
      {
        type: "resolveDomainRuleChange",
        hostname: getCurrentHostname(),
        rules: Array.isArray(changes.domainRules.newValue)
          ? changes.domainRules.newValue
          : [],
        previousRules: Array.isArray(changes.domainRules.oldValue)
          ? changes.domainRules.oldValue
          : [],
      },
      (response) => {
        if (chrome.runtime.lastError || !response?.shouldApply) return;
        temporaryOverride = false;
        applyShadeToDom(response.shadeValue);
      }
    );
  });
}

function renderShadeDom(filterShadeValue) {
  let existing = document.querySelector("#my__custom__eye__plugin__xxx__000");
  if (existing) {
    listenShadeUpdate();
    return; // 防止重复插入
  }

  var node = document.createElement("div");
  node.style = `
    width: 100%;
    height: 100%;
    transition: all .5s;
    position: fixed !important;
    left: 0px !important;
    bottom: 0px !important;
    overflow: hidden !important;
    background: rgba(0, 0, 0, ${filterShadeValue});
    pointer-events: none !important;
    z-index: 2147483647;
  `;
  node.id = "my__custom__eye__plugin__xxx__000";
  document.body.appendChild(node);
  listenShadeUpdate();
}

// 初始化 & 轮询（解决 SPA 页面 DOM 被移除问题）
listenShadeUpdate();
getShadeValue();
if (timer) clearInterval(timer);
timer = setInterval(() => {
  getShadeValue();
}, 1000);
