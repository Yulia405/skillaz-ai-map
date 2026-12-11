(() => {
  const endpoint = "https://skillaz-ai-map-editor-api.zhiltsova-yuliaorel.chatgpt.site/api";
  const quarters = document.querySelector(".quarters");
  const features = [...(quarters?.querySelectorAll("button[data-entry]") ?? [])];
  const printFeatures = [...document.querySelectorAll(".print-quarters .print-feature")];
  const trigger = document.querySelector(".map-edit-trigger");
  const printButton = document.querySelector(".brandbar .print-button");
  if (!features.length || !trigger) return;

  const cards = new Map(features.map((feature, index) => [feature.dataset.entry, {
    feature,
    print: printFeatures[index],
    data: {
      revision: 0,
      title: feature.querySelector(".feature-name span").textContent,
      summary: feature.querySelector(".feature-summary").textContent,
      detail: feature.dataset.detail,
      audience: feature.dataset.audience,
      role: feature.dataset.role,
      benefits: feature.dataset.value.split(" | "),
    },
  }]));

  const mode = document.createElement("div");
  mode.className = "map-edit-mode";
  mode.hidden = true;
  mode.innerHTML = `<p>Режим редактирования. Нажмите на любую карточку.</p>
    <button type="button">Выйти из режима</button>`;
  quarters.before(mode);
  trigger.setAttribute("aria-pressed", "false");

  const dialog = document.createElement("dialog");
  dialog.className = "map-editor";
  dialog.setAttribute("aria-labelledby", "map-editor-title");
  dialog.innerHTML = `
    <header class="map-edit-head">
      <h2 id="map-editor-title">Редактировать карту</h2>
      <button type="button" data-close>К карте</button>
    </header>
    <form class="map-edit-login">
      <label>Пароль редактора
        <input name="password" type="password" required maxlength="256" autocomplete="current-password">
      </label>
      <button type="submit" class="map-edit-primary">Войти</button>
    </form>
    <form class="map-edit-form" hidden>
      <label>Карточка<select name="card"></select></label>
      <label>Название<input name="title" maxlength="100" required></label>
      <label>Краткое описание<textarea name="summary" rows="2" maxlength="280" required></textarea></label>
      <label>Описание в карточке<textarea name="detail" rows="3" maxlength="1400" required></textarea></label>
      <label>Выгоды <small>По одной на строку, до пяти</small>
        <textarea name="benefits" rows="3" maxlength="754" required></textarea>
      </label>
      <div class="map-edit-tags">
        <label>Аудитория<input name="audience" maxlength="100" required></label>
        <label>Стратегическая роль<input name="role" maxlength="100" required></label>
      </div>
      <footer class="map-edit-actions">
        <button type="submit" class="map-edit-primary">Сохранить</button>
        <button type="button" data-refresh hidden>Загрузить актуальную версию</button>
        <button type="button" data-sign-out>Выйти</button>
      </footer>
    </form>
    <p class="map-edit-status" role="status" aria-live="polite"></p>`;
  document.body.append(dialog);

  const login = dialog.querySelector(".map-edit-login");
  const form = dialog.querySelector(".map-edit-form");
  const status = dialog.querySelector(".map-edit-status");
  const selector = form.elements.card;
  const refreshButton = form.querySelector("[data-refresh]");
  const saveButton = form.querySelector('button[type="submit"]');
  const editableFields = ["title", "summary", "detail", "audience", "role"];
  let editingId;
  let token;
  let expires = 0;
  let dirty = false;
  let saving = false;
  let pendingCard;

  async function request(path, options = {}) {
    const response = await fetch(endpoint + path, {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(8000),
      ...options,
    });
    if (!response.ok) {
      const error = new Error("Map API error");
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle("is-error", error);
  }

  function updateCard(id, data) {
    const card = cards.get(id);
    if (!card || data.revision < card.data.revision) return;
    const { feature, print } = card;
    card.data = data;
    feature.querySelector(".feature-name span").textContent = data.title;
    feature.querySelector(".feature-summary").textContent = data.summary;
    feature.querySelector(".feature-value").textContent = data.benefits[0];
    Object.assign(feature.dataset, {
      detail: data.detail,
      audience: data.audience,
      role: data.role,
      value: data.benefits.join(" | "),
    });
    if (print) {
      print.querySelector("h3").textContent = data.title;
      print.querySelector("p").textContent = data.summary;
      print.querySelector(".print-portfolio").textContent = data.audience + " · " + data.role;
    }
    const option = [...selector.options].find(item => item.value === id);
    if (option) option.textContent = data.title + " · " + feature.dataset.quarter;
  }

  async function refreshCards() {
    const updates = await request("/cards");
    for (const [id, data] of Object.entries(updates)) updateCard(id, data);
  }

  let loaded = false;
  const initialLoad = refreshCards().catch(() => {}).finally(() => { loaded = true; });
  printButton?.addEventListener("click", event => {
    if (loaded) return;
    event.stopImmediatePropagation();
    initialLoad.then(() => window.print());
  }, { capture: true });

  for (const [id, card] of cards) {
    selector.add(new Option(card.data.title + " · " + card.feature.dataset.quarter, id));
  }

  function fill(id) {
    const { data } = cards.get(id);
    editingId = selector.value = id;
    for (const field of editableFields) form.elements[field].value = data[field];
    form.elements.benefits.value = data.benefits.join("\n");
    form.dataset.revision = data.revision;
    dirty = false;
    refreshButton.hidden = true;
    saveButton.disabled = false;
    message("");
  }

  function setMode(isEditor) {
    login.hidden = isEditor;
    form.hidden = !isEditor;
    (isEditor ? selector : login.elements.password).focus();
  }

  function showEditing(active) {
    mode.hidden = !active;
    quarters.classList.toggle("is-editing", active);
    trigger.setAttribute("aria-pressed", String(active));
  }

  function signOut() {
    token = undefined;
    expires = 0;
    pendingCard = undefined;
    login.reset();
    showEditing(false);
    setMode(false);
    message("");
  }

  function canDiscard() {
    return !saving && (!dirty || window.confirm("Закрыть без сохранения правок?"));
  }

  trigger.addEventListener("click", () => {
    dialog.showModal();
    if (token && expires * 1000 > Date.now()) {
      fill(editingId ?? selector.value);
      setMode(true);
    } else signOut();
  });
  quarters.addEventListener("click", event => {
    const feature = event.target.closest("button[data-entry]");
    if (!token || !feature || !cards.has(feature.dataset.entry)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    dialog.showModal();
    const id = feature.dataset.entry;
    if (expires * 1000 > Date.now()) {
      fill(id);
      setMode(true);
      return;
    }
    signOut();
    pendingCard = id;
    message("Сессия закончилась. Войдите снова, чтобы отредактировать карточку.", true);
  }, { capture: true });
  mode.querySelector("button").addEventListener("click", () => {
    signOut();
    trigger.focus();
  });
  dialog.querySelector("[data-close]").addEventListener("click", () => {
    if (canDiscard()) dialog.close();
  });
  dialog.addEventListener("cancel", event => {
    if (!canDiscard()) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    login.reset();
    dirty = false;
    trigger.focus();
  });
  form.querySelector("[data-sign-out]").addEventListener("click", () => {
    if (!canDiscard()) return;
    dirty = false;
    signOut();
  });

  login.addEventListener("submit", async event => {
    event.preventDefault();
    const button = login.querySelector("button");
    const password = login.elements.password.value;
    button.disabled = true;
    message("Входим…");
    try {
      const session = await request("/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      await refreshCards();
      if (!dialog.open) return;
      token = session.token;
      expires = session.expires;
      login.reset();
      showEditing(true);
      if (dirty || pendingCard) {
        if (!dirty) fill(pendingCard);
        pendingCard = undefined;
        setMode(true);
        message("");
      } else dialog.close();
    } catch (error) {
      message(error.status === 401 ? "Пароль не подошёл." : "Сервис редактора недоступен. Попробуйте ещё раз.", true);
    } finally {
      button.disabled = false;
    }
  });

  form.addEventListener("input", event => {
    if (event.target !== selector) dirty = true;
  });
  selector.addEventListener("change", () => {
    if (!canDiscard()) {
      selector.value = editingId;
      return;
    }
    fill(selector.value);
  });

  refreshButton.addEventListener("click", async () => {
    if (!canDiscard()) return;
    try {
      await refreshCards();
      fill(editingId);
      message("Актуальная версия загружена.");
    } catch {
      message("Не удалось загрузить актуальную версию.", true);
    }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (saving) return;
    const id = editingId;
    const data = Object.fromEntries(editableFields.map(field => [field, form.elements[field].value.trim()]));
    data.benefits = form.elements.benefits.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    data.revision = Number(form.dataset.revision);
    if (!data.benefits.length || data.benefits.length > 5 || data.benefits.some(value => value.length > 150 || value.includes(" | "))) {
      message("Добавьте от одной до пяти выгод, до 150 символов в каждой строке.", true);
      return;
    }
    saving = true;
    for (const field of form.elements) field.disabled = true;
    message("Сохраняем…");
    try {
      const saved = await request("/cards/" + id, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify(data),
      });
      updateCard(id, saved);
      fill(id);
      message("Сохранено. Обновление видно всем посетителям карты.");
    } catch (error) {
      if (error.status === 401) {
        signOut();
        message("Сессия закончилась. Войдите снова, чтобы сохранить введённый текст.", true);
      } else if (error.status === 409) {
        refreshButton.hidden = false;
        message("Карточку уже обновили. Загрузите актуальную версию перед сохранением.", true);
      } else if (error.status === 400) {
        message("Проверьте, что все поля заполнены и укладываются в лимиты.", true);
      } else {
        message("Не удалось подтвердить сохранение. Проверьте связь и попробуйте снова.", true);
      }
    } finally {
      saving = false;
      for (const field of form.elements) field.disabled = false;
      saveButton.disabled = !refreshButton.hidden;
    }
  });
})();
