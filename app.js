(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const CATEGORY_COLOR = Object.fromEntries(CATEGORIES.map((item) => [item.id, item.color]));
  const SOURCE_MAP = Object.fromEntries(SOURCES.map((item) => [item.id, item]));
  const KNOWLEDGE_MAP = Object.fromEntries(KNOWLEDGE.map((item) => [item.id, item]));

  const state = {
    view: "dashboard",
    category: "all",
    search: "",
    riskLevel: "1",
    emergencyId: EMERGENCY_SCENARIOS[0].id,
    chatBusy: false,
    quiz: {
      questions: [],
      index: 0,
      score: 0,
      answered: false,
      mistakes: [],
      active: false
    }
  };

  const VIEW_LABELS = {
    dashboard: "安全概览",
    assistant: "智能问答",
    knowledge: "知识库",
    risk: "风险分级",
    emergency: "应急速查",
    quiz: "安全测评",
    sources: "资料来源"
  };

  const URGENT_TERMS = [
    "溅到眼睛", "溅眼", "化学品进眼", "眼睛受伤", "着火", "火灾", "爆炸", "泄漏",
    "晕倒", "触电", "灼伤", "烧伤", "割伤", "中毒", "呼吸困难", "报警"
  ];

  function escapeHTML(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function normalize(text) {
    return String(text)
      .toLowerCase()
      .replace(/[\s，。！？、；：,.!?;:“”"'（）()《》【】\-_/\\]/g, "");
  }

  function getTimeLabel() {
    return new Intl.DateTimeFormat("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(new Date());
  }

  function toast(message) {
    const node = $("#toast");
    $("#toastText").textContent = message;
    node.classList.add("show");
    window.clearTimeout(toast.timer);
    toast.timer = window.setTimeout(() => node.classList.remove("show"), 2200);
  }

  function showView(view) {
    if (!VIEW_LABELS[view]) return;
    state.view = view;
    $$(".view").forEach((node) => node.classList.toggle("active", node.id === `view-${view}`));
    $$(".nav-item").forEach((node) => node.classList.toggle("active", node.dataset.view === view));
    $("#currentCrumb").textContent = VIEW_LABELS[view];
    document.body.classList.remove("sidebar-open");
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (view === "assistant") {
      window.setTimeout(() => $("#chatInput")?.focus(), 250);
    }
  }

  function renderDashboard() {
    const featured = KNOWLEDGE.filter((item) => item.featured).slice(0, 4);
    $("#featuredFaqs").innerHTML = featured.map((item) => `
      <button class="faq-card" type="button" data-knowledge-id="${item.id}">
        <span class="faq-tag">${escapeHTML(item.category)}</span>
        <h4>${escapeHTML(item.title)}</h4>
        <p>${escapeHTML(item.summary)}</p>
      </button>
    `).join("");

    $("#topicStrip").innerHTML = CATEGORIES.filter((item) => item.id !== "all").map((cat) => {
      const count = KNOWLEDGE.filter((item) => item.category === cat.id).length;
      return `
        <button class="topic-chip" type="button" data-topic="${escapeHTML(cat.id)}" style="--topic-color:${cat.color}">
          <span class="topic-dot"></span>
          <span>${escapeHTML(cat.name)}</span>
          <b>${count}</b>
        </button>
      `;
    }).join("");

    $("#knowledgeStat").textContent = KNOWLEDGE.length;
    renderChecklist();
  }

  function getChecklistState() {
    try {
      return JSON.parse(localStorage.getItem("qust-lab-checklist") || "{}");
    } catch {
      return {};
    }
  }

  function renderChecklist() {
    const checked = getChecklistState();
    $("#checklistItems").innerHTML = CHECKLIST.map((item) => `
      <label class="check-item">
        <input type="checkbox" value="${item.id}" ${checked[item.id] ? "checked" : ""}>
        <span class="check-box"></span>
        <span class="check-item-text">${escapeHTML(item.text)}<small>${escapeHTML(item.hint)}</small></span>
      </label>
    `).join("");
    updateChecklistProgress();
  }

  function updateChecklistProgress() {
    const boxes = $$("#checklistItems input");
    const total = boxes.length || CHECKLIST.length;
    const done = boxes.filter((item) => item.checked).length;
    const percent = (done / total) * 100;
    $("#checkProgress").style.setProperty("--progress", `${percent}%`);
    $("#checkProgressText").textContent = `${done}/${total}`;
  }

  function saveChecklist() {
    const checked = {};
    $$("#checklistItems input").forEach((item) => {
      if (item.checked) checked[item.value] = true;
    });
    localStorage.setItem("qust-lab-checklist", JSON.stringify(checked));
    updateChecklistProgress();
    if (Object.keys(checked).length === CHECKLIST.length) {
      toast("今日安全检查全部完成");
    }
  }

  function renderFilterRow() {
    $("#filterRow").innerHTML = CATEGORIES.map((cat) => {
      const count = cat.id === "all"
        ? KNOWLEDGE.length
        : KNOWLEDGE.filter((item) => item.category === cat.id).length;
      return `
        <button class="filter-btn ${state.category === cat.id ? "active" : ""}" type="button" data-category="${escapeHTML(cat.id)}">
          ${escapeHTML(cat.name)} <b>${count}</b>
        </button>
      `;
    }).join("");
  }

  function matchesKnowledge(item, query) {
    if (!query) return true;
    const haystack = normalize([
      item.title,
      item.summary,
      item.category,
      item.detail.join(" "),
      item.tags.join(" "),
      item.keywords.join(" ")
    ].join(" "));
    return normalize(query).split(/\s+/).filter(Boolean).every((part) => haystack.includes(part));
  }

  function renderKnowledge() {
    renderFilterRow();
    const results = KNOWLEDGE.filter((item) => {
      const categoryMatch = state.category === "all" || item.category === state.category;
      return categoryMatch && matchesKnowledge(item, state.search);
    });

    $("#knowledgeCount").textContent = `找到 ${results.length} 条知识`;
    if (!results.length) {
      $("#knowledgeGrid").innerHTML = `
        <div class="empty-state">
          <svg class="icon"><use href="#i-search"></use></svg>
          <strong>没有找到匹配内容</strong>
          <p>尝试搜索“准入”“废液”“气瓶”“洗眼器”等关键词，或切换到全部主题。</p>
        </div>
      `;
      return;
    }

    $("#knowledgeGrid").innerHTML = results.map((item) => {
      const color = CATEGORY_COLOR[item.category] || CATEGORY_COLOR.all;
      const sourceText = item.source.slice(0, 2).join(" · ");
      return `
        <article class="knowledge-card" data-knowledge-id="${item.id}" tabindex="0" style="--card-color:${color}">
          <div class="knowledge-card-top">
            <span class="category-label">${escapeHTML(item.category)}</span>
            ${item.hot ? '<span class="hot-label">高频</span>' : ""}
          </div>
          <h3>${escapeHTML(item.title)}</h3>
          <p>${escapeHTML(item.summary)}</p>
          <div class="knowledge-card-footer">
            <div class="tag-row">
              <span class="tiny-tag">${escapeHTML(sourceText)}</span>
              ${item.tags[0] ? `<span class="tiny-tag">${escapeHTML(item.tags[0])}</span>` : ""}
            </div>
            <span class="card-arrow"><svg class="icon"><use href="#i-arrow"></use></svg></span>
          </div>
        </article>
      `;
    }).join("");
  }

  function getSourceLinks(sourceIds) {
    return sourceIds.map((id) => {
      const source = SOURCE_MAP[id];
      if (!source) return "";
      return `
        <a class="modal-source-link" href="${source.url || "#"}" ${source.url ? 'target="_blank" rel="noopener"' : ""}>
          <span>${escapeHTML(source.title)}</span>
          <span>${escapeHTML(source.id)} ↗</span>
        </a>
      `;
    }).join("");
  }

  function openKnowledge(id) {
    const item = KNOWLEDGE_MAP[id];
    if (!item) return;
    const color = CATEGORY_COLOR[item.category] || CATEGORY_COLOR.all;
    $("#modalCategory").textContent = item.category;
    $("#modalCategory").style.setProperty("--card-color", color);
    $("#modalTitle").textContent = item.title;
    $("#modalBody").innerHTML = `
      <p class="modal-summary">${escapeHTML(item.summary)}</p>
      <ul class="detail-list">
        ${item.detail.map((line) => `<li>${escapeHTML(line)}</li>`).join("")}
      </ul>
      <div class="modal-actions">
        ${item.actions.map((action) => `<span class="answer-action">${escapeHTML(action)}</span>`).join("")}
      </div>
      <div class="modal-source-row">
        <span>依据资料</span>
        <div class="modal-source-links">${getSourceLinks(item.source)}</div>
      </div>
    `;
    openModal();
  }

  function openSource(sourceId) {
    const source = SOURCE_MAP[sourceId];
    if (!source) {
      toast("该依据为校内提炼规则，无独立原文链接");
      return;
    }
    $("#modalCategory").textContent = source.type;
    $("#modalCategory").style.setProperty("--card-color", CATEGORY_COLOR.all);
    $("#modalTitle").textContent = source.title;
    $("#modalBody").innerHTML = `
      <p class="modal-summary">资料来源：${escapeHTML(source.id)}，发布日期/版本：${escapeHTML(source.date)}。</p>
      <ul class="detail-list">
        <li>该资料已用于构建本知识库中的相关制度、操作要求与应急知识。</li>
        <li>本页展示为学习型提炼内容，不替代正式原文；遇到制度更新或歧义，应以学校最新正式文件为准。</li>
        <li>若资料为扫描件，未提取的文字不会被智能体编造。</li>
      </ul>
      <div class="modal-source-row">
        <span>原文入口</span>
        <div class="modal-source-links">${getSourceLinks([source.id])}</div>
      </div>
    `;
    openModal();
  }

  function openModal() {
    $("#knowledgeModal").classList.add("open");
    document.body.style.overflow = "hidden";
  }

  function closeModal() {
    $("#knowledgeModal").classList.remove("open");
    document.body.style.overflow = "";
  }

  function renderSources() {
    $("#sourceTableBody").innerHTML = SOURCES.map((source) => `
      <tr>
        <td><span class="source-id">${escapeHTML(source.id)}</span></td>
        <td>
          <span class="source-title">${escapeHTML(source.title)}</span>
          <span class="source-type">${escapeHTML(source.type)}</span>
        </td>
        <td>${escapeHTML(source.date)}</td>
        <td>${escapeHTML(source.category)}</td>
        <td>
          ${source.url
            ? `<a class="source-open" href="${source.url}" target="_blank" rel="noopener">查看 <svg class="icon"><use href="#i-arrow"></use></svg></a>`
            : '<span class="source-type">派生规则库</span>'}
        </td>
      </tr>
    `).join("");
  }

  function renderRisk() {
    const level = RISK_LEVELS[state.riskLevel];
    const category = $("#labCategory").value;
    const colors = { "1": "#bd3e37", "2": "#d97832", "3": "#d1a038", "4": "#3a7895" };
    const color = colors[state.riskLevel];
    $("#riskResult").style.setProperty("--risk-color", color);
    $("#riskResult").innerHTML = `
      <div class="risk-hero">
        <div class="risk-hero-label">${escapeHTML(category)} · 安全要求速查</div>
        <h2>${escapeHTML(level.name)}</h2>
        <p>${escapeHTML(level.label)}：${escapeHTML(level.intro)}</p>
      </div>
      <div class="risk-metrics">
        <div class="risk-metric">
          <span>准入安全培训</span>
          <b>${escapeHTML(level.training)}</b>
          <small>按分级办法第十九条</small>
        </div>
        <div class="risk-metric">
          <span>后续年度培训</span>
          <b>${escapeHTML(level.annual)}</b>
          <small>之后每年</small>
        </div>
        <div class="risk-metric">
          <span>应急演练</span>
          <b>${escapeHTML(level.drills)}</b>
          <small>含重要危险源演练要求</small>
        </div>
      </div>
      <div class="risk-detail-grid">
        <div class="risk-detail">
          <h3>检查频次</h3>
          <div class="check-frequency">
            <div class="freq-row"><span>学校层面</span><b>${escapeHTML(level.school)}</b></div>
            <div class="freq-row"><span>督导专家</span><b>${escapeHTML(level.expert)}</b></div>
            <div class="freq-row"><span>二级单位</span><b>${escapeHTML(level.dept)}</b></div>
            <div class="freq-row"><span>实验室</span><b>${escapeHTML(level.lab)}</b></div>
          </div>
        </div>
        <div class="risk-detail">
          <h3>本级重点要求</h3>
          <ul class="extra-list">
            ${level.extras.map((item) => `<li>${escapeHTML(item)}</li>`).join("")}
          </ul>
        </div>
      </div>
    `;
  }

  function getEmergencyIcon(icon) {
    const map = {
      eye: "i-eye",
      spill: "i-spill",
      fire: "i-fire",
      gas: "i-gas",
      bolt: "i-bolt",
      waste: "i-waste"
    };
    return map[icon] || "i-siren";
  }

  function renderEmergencyCards() {
    $("#emergencyCards").innerHTML = EMERGENCY_SCENARIOS.map((scenario) => `
      <button class="emergency-card ${scenario.id === state.emergencyId ? "active" : ""}" type="button" data-emergency="${scenario.id}">
        <span class="emergency-card-icon"><svg class="icon"><use href="#${getEmergencyIcon(scenario.icon)}"></use></svg></span>
        <span class="emergency-level">${escapeHTML(scenario.level)}</span>
        <h3>${escapeHTML(scenario.title)}</h3>
        <p>${escapeHTML(scenario.subtitle)}</p>
      </button>
    `).join("");
  }

  function renderEmergencyDetail() {
    const scenario = EMERGENCY_SCENARIOS.find((item) => item.id === state.emergencyId) || EMERGENCY_SCENARIOS[0];
    $("#emergencyDetail").innerHTML = `
      <div class="emergency-detail-head">
        <div>
          <h2>${escapeHTML(scenario.title)}</h2>
          <p>${escapeHTML(scenario.subtitle)} · 先确保自身安全，无法控制时立即撤离并报警</p>
        </div>
        <button class="detail-source" type="button" data-source-id="${scenario.source[0]}">依据 ${escapeHTML(scenario.source.join(" / "))}</button>
      </div>
      <div class="emergency-detail-body">
        <ol class="step-list">
          ${scenario.steps.map((step, index) => `
            <li class="step-item">
              <span class="step-number">${String(index + 1).padStart(2, "0")}</span>
              <p>${escapeHTML(step)}</p>
            </li>
          `).join("")}
        </ol>
        <div class="dont-card">
          <h3><svg class="icon" style="width:14px;height:14px"><use href="#i-alert"></use></svg>不要这样做</h3>
          <ul>${scenario.donts.map((item) => `<li>${escapeHTML(item)}</li>`).join("")}</ul>
        </div>
      </div>
    `;
  }

  function renderAssistantSuggestions() {
    $("#assistantSuggestions").innerHTML = SUGGESTED_QUESTIONS.slice(0, 5).map((question) => `
      <button class="suggestion-chip" type="button" data-question="${escapeHTML(question)}">${escapeHTML(question)}</button>
    `).join("");
  }

  function sourceTags(sourceIds) {
    return sourceIds.map((id) => `
      <button class="source-tag" type="button" data-source-id="${id}">${escapeHTML(id)}</button>
    `).join("");
  }

  function addChatMessage(role, html, quickReplies = []) {
    const row = document.createElement("div");
    row.className = `chat-message ${role}`;
    row.innerHTML = `
      <div class="message-avatar">
        <svg class="icon"><use href="#${role === "user" ? "i-user" : "i-shield"}"></use></svg>
      </div>
      <div class="message-body">
        <div class="message-bubble">${html}</div>
        <div class="message-time">${getTimeLabel()}</div>
      </div>
    `;
    $("#chatMessages").appendChild(row);
    if (quickReplies.length) {
      const quick = document.createElement("div");
      quick.className = "quick-replies";
      quick.innerHTML = quickReplies.map((item) => `
        <button class="quick-reply" type="button" data-question="${escapeHTML(item)}">${escapeHTML(item)}</button>
      `).join("");
      $("#chatMessages").appendChild(quick);
    }
    $("#chatMessages").scrollTop = $("#chatMessages").scrollHeight;
    return row;
  }

  function showTyping() {
    const row = document.createElement("div");
    row.className = "chat-message";
    row.id = "typingMessage";
    row.innerHTML = `
      <div class="message-avatar"><svg class="icon"><use href="#i-shield"></use></svg></div>
      <div class="message-body">
        <div class="message-bubble"><span class="typing"><i></i><i></i><i></i></span></div>
      </div>
    `;
    $("#chatMessages").appendChild(row);
    $("#chatMessages").scrollTop = $("#chatMessages").scrollHeight;
  }

  function renderWelcomeMessage() {
    addChatMessage(
      "assistant",
      `
        <div class="answer-title">你好，我是青科安全助手</div>
        <p class="answer-lead">我可以根据已收录的校内资料，回答实验准入、危化品、危废、气瓶、风险分级和应急处置问题，并给出依据编号。</p>
        <p class="answer-lead" style="margin-bottom:0">如果是正在发生的紧急情况，请先停止危险源、疏散并拨打 119 / 120，不要只依赖聊天回答。</p>
      `,
      ["怎样获得实验室准入资格？", "废液桶最多能装多少？", "洗眼器平时检查什么？"]
    );
  }

  function getIntentBoost(query) {
    const boosts = [];
    const rules = [
      { terms: ["准入资格", "怎么准入", "进入实验室", "新生", "通过考试"], ids: ["K001", "K003"] },
      { terms: ["多少分", "合格线", "考试时间", "考多久", "考什么"], ids: ["K002"] },
      { terms: ["培训多少", "多少学时", "演练几次"], ids: ["K007"] },
      { terms: ["检查频次", "多久检查", "每周检查", "每月检查"], ids: ["K008"] },
      { terms: ["废液", "废液桶", "能装多少", "装多满", "75", "三分之二"], ids: ["K017", "K020"] },
      { terms: ["眼睛", "溅眼", "洗眼", "进眼里"], ids: ["K031"] },
      { terms: ["泄漏", "打翻", "洒了", "试剂洒"], ids: ["K032"] },
      { terms: ["一氧化碳", "燃气", "闻到", "气体泄漏", "报警"], ids: ["K033"] },
      { terms: ["着火", "火灾", "起火", "先灭火"], ids: ["K034"] },
      { terms: ["触电", "电击"], ids: ["K035"] },
      { terms: ["离开实验室", "关水", "关电", "关气", "四防四关"], ids: ["K036"] },
      { terms: ["无人值守", "过夜", "夜间实验"], ids: ["K037"] },
      { terms: ["重大隐患", "还能实验", "继续实验"], ids: ["K010"] },
      { terms: ["气瓶", "钢瓶", "总阀", "用完关阀"], ids: ["K021", "K022"] },
      { terms: ["烘箱", "马弗炉", "加热设备"], ids: ["K023"] },
      { terms: ["吃东西", "喝水", "饮食", "睡觉", "吸烟"], ids: ["K028"] },
      { terms: ["通风柜", "通风橱"], ids: ["K014"] },
      { terms: ["插座", "接线板", "漏电保护", "大功率"], ids: ["K026"] },
      { terms: ["个人防护", "实验服", "护目镜", "手套"], ids: ["K027", "K025"] },
      { terms: ["消防通道", "逃生", "疏散路线"], ids: ["K029"] },
      { terms: ["灭火器", "急救箱"], ids: ["K041"] },
      { terms: ["风险评估", "实验前准备"], ids: ["K038"] },
      { terms: ["危险废物转运", "入库单", "转运", "送贮"], ids: ["K044"] },
      { terms: ["过期试剂", "废试剂", "废药品"], ids: ["K019"] },
      { terms: ["碎玻璃", "空瓶", "枪头", "离心管"], ids: ["K018"] },
      { terms: ["安全信息牌", "门口牌子"], ids: ["K009"] },
      { terms: ["易制毒", "易制爆", "管控化学品"], ids: ["K012"] },
      { terms: ["冰箱", "冷藏"], ids: ["K015"] },
      { terms: ["标签", "无名瓶"], ids: ["K013"] },
      { terms: ["机械", "车床", "钻床", "手套卷入"], ids: ["K025"] },
      { terms: ["压力容器", "特种设备", "持证"], ids: ["K024"] },
      { terms: ["谁负责", "责任人", "责任书"], ids: ["K046"] },
      { terms: ["氢气", "氢气发生器"], ids: ["K047"] },
      { terms: ["危险工艺", "化工工艺"], ids: ["K048"] }
    ];
    rules.forEach((rule) => {
      if (rule.terms.some((term) => query.includes(normalize(term)))) {
        rule.ids.forEach((id) => boosts.push(id));
      }
    });
    return boosts;
  }

  function rankKnowledge(question) {
    const query = normalize(question);
    const boosts = getIntentBoost(query);
    return KNOWLEDGE.map((item) => {
      let score = 0;
      const title = normalize(item.title);
      const summary = normalize(item.summary);
      const tags = item.tags.map(normalize);
      const keywords = item.keywords.map(normalize);
      const detail = normalize(item.detail.join(""));

      if (title === query) score += 40;
      if (title.includes(query) || query.includes(title)) score += 18;
      keywords.forEach((keyword) => {
        if (query.includes(keyword)) score += 7 + Math.min(keyword.length, 8);
        if (keyword.includes(query) && query.length >= 2) score += 4;
      });
      tags.forEach((tag) => {
        if (query.includes(tag)) score += 4;
      });
      if (summary.includes(query) && query.length >= 3) score += 5;
      if (detail.includes(query) && query.length >= 3) score += 3;
      const boostIndex = boosts.indexOf(item.id);
      if (boostIndex >= 0) score += 30 - boostIndex;

      return { item, score };
    }).sort((a, b) => b.score - a.score);
  }

  function buildAssistantAnswer(question) {
    const ranked = rankKnowledge(question);
    const best = ranked[0];
    if (!best || best.score < 6) {
      return {
        html: `
          <div class="answer-title">暂时没有找到直接依据</div>
          <p class="answer-lead">我目前收录了准入考试、风险分级、危化品、危险废物、气体与设备、消防应急和日常规范等内容。</p>
          <p class="answer-lead">可以换一种问法，或提供“化学品名称 + 操作场景”，例如：“少量乙醇洒在台面上怎么办？”</p>
          <div class="answer-note">涉及正在发生的人身伤害、火灾、爆炸或无法控制的泄漏，请立即启动现场应急预案并拨打 119 / 120。</div>
        `,
        quick: ["化学品溅到眼睛怎么办？", "废液桶最多能装多少？", "实验室哪些行为被禁止？"]
      };
    }

    const item = best.item;
    const query = normalize(question);
    const isUrgent = URGENT_TERMS.some((term) => query.includes(normalize(term)));
    const related = ranked.slice(1, 4).filter((entry) => entry.score > 0).map((entry) => entry.item.title);
    const points = item.detail.slice(0, isUrgent ? 5 : 4).map((line) => `<li>${escapeHTML(line)}</li>`).join("");
    const urgentNote = isUrgent
      ? `<div class="answer-note">紧急提醒：先停止危险源、保护自身并呼救。火灾/爆炸拨打 119，人员重伤拨打 120；无法控制时立即撤离，不要冒险处置。</div>`
      : "";
    const conflictNote = item.id === "K017"
      ? `<div class="answer-note">口径提示：2026 专项指导为“不超过 75%”，分级分类办法概括为“不超过 2/3”。请执行当年专项通知及更严格标准。</div>`
      : "";

    return {
      html: `
        <div class="answer-title">${escapeHTML(item.title)}</div>
        <p class="answer-lead">${escapeHTML(item.summary)}</p>
        <ul class="answer-list">${points}</ul>
        <div class="answer-actions">${item.actions.map((action) => `<span class="answer-action">${escapeHTML(action)}</span>`).join("")}</div>
        <div class="answer-sources"><span>依据</span>${sourceTags(item.source)}</div>
        ${urgentNote}
        ${conflictNote}
      `,
      quick: related.length ? related : ["查看风险分级要求", "打开安全测评"]
    };
  }

  function submitQuestion(rawQuestion) {
    const question = String(rawQuestion || "").trim();
    if (!question || state.chatBusy) return;
    state.chatBusy = true;
    addChatMessage("user", escapeHTML(question));
    showTyping();
    const answer = buildAssistantAnswer(question);
    window.setTimeout(() => {
      $("#typingMessage")?.remove();
      addChatMessage("assistant", answer.html, answer.quick);
      state.chatBusy = false;
    }, 520);
  }

  function resetChat() {
    $("#chatMessages").innerHTML = "";
    state.chatBusy = false;
    renderWelcomeMessage();
    toast("对话已清空");
  }

  function shuffle(items) {
    const result = [...items];
    for (let index = result.length - 1; index > 0; index -= 1) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [result[index], result[randomIndex]] = [result[randomIndex], result[index]];
    }
    return result;
  }

  function startQuiz() {
    state.quiz = {
      questions: shuffle(QUIZ).slice(0, 10),
      index: 0,
      score: 0,
      answered: false,
      mistakes: [],
      active: true
    };
    $("#quizIntro").style.display = "none";
    $("#quizResult").style.display = "none";
    $("#quizArea").style.display = "block";
    renderQuizQuestion();
  }

  function renderQuizQuestion() {
    const quiz = state.quiz;
    const current = quiz.questions[quiz.index];
    quiz.answered = false;
    $("#quizProgressText").textContent = `${quiz.index + 1} / ${quiz.questions.length}`;
    $("#quizProgressFill").style.width = `${((quiz.index + 1) / quiz.questions.length) * 100}%`;
    $("#questionNumber").textContent = `QUESTION ${String(quiz.index + 1).padStart(2, "0")}`;
    $("#questionTitle").textContent = current.q;
    $("#optionList").innerHTML = current.options.map((option, index) => `
      <button class="option-btn" type="button" data-option="${index}">
        <span class="option-letter">${String.fromCharCode(65 + index)}</span>
        <span>${escapeHTML(option)}</span>
      </button>
    `).join("");
    $("#quizFeedback").classList.remove("show");
    $("#feedbackTitle").textContent = "";
    $("#feedbackText").textContent = "";
    $("#nextQuestion").disabled = true;
    $("#nextQuestion").innerHTML = quiz.index === quiz.questions.length - 1
      ? '查看结果 <svg class="icon"><use href="#i-arrow"></use></svg>'
      : '下一题 <svg class="icon"><use href="#i-arrow"></use></svg>';
  }

  function answerQuiz(selectedIndex) {
    const quiz = state.quiz;
    if (!quiz.active || quiz.answered) return;
    const current = quiz.questions[quiz.index];
    const correct = selectedIndex === current.answer;
    quiz.answered = true;
    if (correct) {
      quiz.score += 10;
    } else {
      quiz.mistakes.push({
        question: current.q,
        correct: current.options[current.answer],
        explain: current.explain
      });
    }

    $$("#optionList .option-btn").forEach((button, index) => {
      button.disabled = true;
      if (index === current.answer) button.classList.add("correct");
      if (index === selectedIndex && !correct) button.classList.add("wrong");
    });

    $("#feedbackTitle").textContent = correct ? "回答正确" : `正确答案：${current.options[current.answer]}`;
    $("#feedbackText").textContent = current.explain;
    $("#quizFeedback").classList.add("show");
    $("#nextQuestion").disabled = false;
  }

  function nextQuizQuestion() {
    const quiz = state.quiz;
    if (!quiz.answered) return;
    if (quiz.index >= quiz.questions.length - 1) {
      finishQuiz();
      return;
    }
    quiz.index += 1;
    renderQuizQuestion();
  }

  function finishQuiz() {
    const quiz = state.quiz;
    quiz.active = false;
    $("#quizArea").style.display = "none";
    $("#quizResult").style.display = "block";
    $("#scoreRing").style.setProperty("--score", `${quiz.score}%`);
    $("#scoreNumber").textContent = quiz.score;

    let title = "测评完成";
    let text = "继续巩固薄弱知识点，正式准入考试仍以学校系统为准。";
    if (quiz.score === 100) {
      title = "安全意识满分";
      text = "全部答对。仍请结合实际危险源、SDS 和本实验室规程开展实验。";
    } else if (quiz.score >= 80) {
      title = "掌握良好";
      text = "基础掌握较好，建议复习错题涉及的制度与操作细节。";
    } else if (quiz.score >= 60) {
      title = "还需要巩固";
      text = "建议重点复习准入、危废、气瓶与应急处置，再测一次。";
    } else {
      title = "请重新学习后再实验";
      text = "当前对关键安全规则掌握不足，建议先浏览知识库并咨询实验室负责人。";
    }
    $("#quizResultTitle").textContent = title;
    $("#quizResultText").textContent = text;

    if (quiz.mistakes.length) {
      $("#reviewList").innerHTML = quiz.mistakes.map((item, index) => `
        <div class="review-item">
          <b>${index + 1}. ${escapeHTML(item.question)}</b>
          <span>正确答案：${escapeHTML(item.correct)}。${escapeHTML(item.explain)}</span>
        </div>
      `).join("");
    } else {
      $("#reviewList").innerHTML = `
        <div class="review-item">
          <b>本轮没有错题</b>
          <span>继续保持，并把知识用于真实实验前的风险评估。</span>
        </div>
      `;
    }
    updateBestScore(quiz.score);
  }

  function updateBestScore(score) {
    const previous = Number(localStorage.getItem("qust-lab-best-score") || 0);
    if (score > previous) {
      localStorage.setItem("qust-lab-best-score", String(score));
    }
    renderBestScore();
  }

  function renderBestScore() {
    const best = Number(localStorage.getItem("qust-lab-best-score") || 0);
    $("#bestScore").textContent = best ? `${best}` : "—";
    $("#bestScoreText").textContent = best ? "测评最高分 · 满分 100" : "完成一次测评后记录";
  }

  function openTopic(category) {
    state.category = category;
    state.search = "";
    $("#knowledgeSearch").value = "";
    renderKnowledge();
    showView("knowledge");
  }

  function bindEvents() {
    document.addEventListener("click", (event) => {
      const nav = event.target.closest("[data-view]");
      if (nav) {
        showView(nav.dataset.view);
        return;
      }

      const viewTarget = event.target.closest("[data-view-target]");
      if (viewTarget) {
        showView(viewTarget.dataset.viewTarget);
        return;
      }

      const knowledgeNode = event.target.closest("[data-knowledge-id]");
      if (knowledgeNode) {
        openKnowledge(knowledgeNode.dataset.knowledgeId);
        return;
      }

      const topic = event.target.closest("[data-topic]");
      if (topic) {
        openTopic(topic.dataset.topic);
        return;
      }

      const category = event.target.closest("[data-category]");
      if (category) {
        state.category = category.dataset.category;
        renderKnowledge();
        return;
      }

      const emergency = event.target.closest("[data-emergency]");
      if (emergency) {
        state.emergencyId = emergency.dataset.emergency;
        renderEmergencyCards();
        renderEmergencyDetail();
        return;
      }

      const source = event.target.closest("[data-source-id]");
      if (source) {
        openSource(source.dataset.sourceId);
        return;
      }

      const question = event.target.closest("[data-question]");
      if (question) {
        showView("assistant");
        submitQuestion(question.dataset.question);
        return;
      }

      if (event.target.closest("[data-close-sidebar]")) {
        document.body.classList.remove("sidebar-open");
      }
    });

    $("#menuToggle").addEventListener("click", () => document.body.classList.add("sidebar-open"));

    $("#heroAskForm").addEventListener("submit", (event) => {
      event.preventDefault();
      const value = $("#heroAskInput").value.trim();
      if (!value) return;
      showView("assistant");
      submitQuestion(value);
      $("#heroAskInput").value = "";
    });

    $("#chatForm").addEventListener("submit", (event) => {
      event.preventDefault();
      const input = $("#chatInput");
      const value = input.value.trim();
      if (!value) return;
      input.value = "";
      submitQuestion(value);
    });

    $("#chatInput").addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        $("#chatForm").requestSubmit();
      }
    });

    $("#clearChat").addEventListener("click", resetChat);
    $("#chatHelp").addEventListener("click", () => {
      toast("可询问制度、操作、风险分级和应急场景；回答会附资料来源");
    });

    $("#checklistItems").addEventListener("change", saveChecklist);

    $("#knowledgeSearch").addEventListener("input", (event) => {
      state.search = event.target.value.trim();
      renderKnowledge();
    });

    $("#labCategory").addEventListener("change", renderRisk);
    $("#levelSelector").addEventListener("click", (event) => {
      const option = event.target.closest("[data-level]");
      if (!option) return;
      state.riskLevel = option.dataset.level;
      $$(".level-option").forEach((node) => node.classList.toggle("active", node === option));
      renderRisk();
    });

    $("#startQuiz").addEventListener("click", startQuiz);
    $("#restartQuiz").addEventListener("click", startQuiz);
    $("#optionList").addEventListener("click", (event) => {
      const option = event.target.closest("[data-option]");
      if (!option) return;
      answerQuiz(Number(option.dataset.option));
    });
    $("#nextQuestion").addEventListener("click", nextQuizQuestion);

    $("#modalClose").addEventListener("click", closeModal);
    $("#knowledgeModal").addEventListener("click", (event) => {
      if (event.target === $("#knowledgeModal")) closeModal();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeModal();
    });
  }

  function init() {
    renderDashboard();
    renderKnowledge();
    renderSources();
    renderRisk();
    renderEmergencyCards();
    renderEmergencyDetail();
    renderAssistantSuggestions();
    renderWelcomeMessage();
    renderBestScore();
    bindEvents();
  }

  init();
})();
