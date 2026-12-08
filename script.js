"use strict";

const STORAGE_KEY = "carzone-demo-listings-v1";
const FALLBACK_IMAGE = `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 440"><rect width="800" height="440" fill="#f2f2ed"/><circle cx="650" cy="90" r="52" fill="#f5c400"/><path d="M145 266l38-84c10-21 27-32 51-32h252c27 0 43 12 57 34l48 82h36c25 0 43 18 43 43v28H128v-29c0-25 7-42 17-42z" fill="#252724"/><path d="M211 188c7-14 17-20 34-20h239c19 0 29 7 39 22l39 65H181z" fill="#b9c3c0"/><path d="M142 267h493" stroke="#f5c400" stroke-width="9"/><circle cx="235" cy="337" r="39" fill="#171817"/><circle cx="235" cy="337" r="17" fill="#f2f2ed"/><circle cx="565" cy="337" r="39" fill="#171817"/><circle cx="565" cy="337" r="17" fill="#f2f2ed"/><text x="400" y="410" text-anchor="middle" fill="#777a76" font-family="Arial,sans-serif" font-size="17" font-weight="700" letter-spacing="5">CARZONE.UZ</text></svg>'
 )}`;

const defaultCars = [
  {
    id: "cobalt-2022", brand: "Chevrolet", model: "Cobalt", year: 2022,
    price: 13800, mileage: 42000, city: "Toshkent",
    image: "./chevrolet-cobalt.jpg",
    imageCredit: "Raf24~commonswiki / CC BY 4.0 / https://commons.wikimedia.org/wiki/File:Chevrolet_Cobalt,_Toshkent.jpg",
    description: "Yaxshi holatda, oilaviy foydalanilgan. Salon ozoda, texnik ko'rikdan o'tgan. Hujjatlari joyida."
  },
  {
    id: "malibu-2021", brand: "Chevrolet", model: "Malibu", year: 2021,
    price: 27900, mileage: 58000, city: "Samarqand",
    image: "./chevrolet-malibu.jpg",
    imageCredit: "Kevauto / CC BY-SA 4.0 / https://commons.wikimedia.org/wiki/File:2019_Chevrolet_Malibu_(facelift)_LT,_front_10.19.19.jpg",
    description: "Qulay va shinam sedan. Barcha xizmatlar vaqtida bajarilgan, sinov uchun tayyor."
  },
  {
    id: "onix-2023", brand: "Chevrolet", model: "Onix", year: 2023,
    price: 16900, mileage: 18500, city: "Toshkent",
    image: "./chevrolet-onix.jpg",
    imageCredit: "Just a Man / CC BY 4.0 / https://commons.wikimedia.org/wiki/File:2022_Chevrolet_Onix_RS_1.0_Turbo.jpg",
    description: "Tejamkor va zamonaviy avtomobil. Kam yurgan, juda yaxshi holatda."
  },
  {
    id: "k5-2022", brand: "Kia", model: "K5", year: 2022,
    price: 32500, mileage: 36000, city: "Buxoro",
    image: "./kia-k5.jpg",
    imageCredit: "Benespit / CC BY-SA 4.0 / https://commons.wikimedia.org/wiki/File:0_Kia_K5_(DL3)_1.jpg",
    description: "Zamonaviy dizayn va qulay salon. Avtomobil ehtiyotkorlik bilan haydalgan."
  },
  {
    id: "sonata-2021", brand: "Hyundai", model: "Sonata", year: 2021,
    price: 29800, mileage: 49000, city: "Farg'ona",
    image: "./hyundai-sonata.jpg",
    imageCredit: "Benespit / CC BY-SA 4.0 / https://commons.wikimedia.org/wiki/File:0_Hyundai_Sonata_(DN8)fl_1.jpg",
    description: "Ishonchli, keng va qulay sedan. Salon toza, barcha tizimlari soz."
  },
  {
    id: "camry-2020", brand: "Toyota", model: "Camry", year: 2020,
    price: 35900, mileage: 67000, city: "Toshkent",
    image: "./toyota-camry.jpg",
    imageCredit: "Throwawayacc222 / CC0 / https://commons.wikimedia.org/wiki/File:2020_Toyota_Camry_S-Edition_front.jpg",
    description: "Ishonchliligi bilan tanilgan avtomobil. Yaxshi holatda, ko'rib baho berishingiz mumkin."
  }
];

const carGrid = document.querySelector("#car-grid");
const emptyState = document.querySelector("#empty-state");
const resultsLabel = document.querySelector("#results-label");
const listingCount = document.querySelector("#listing-count");
const toast = document.querySelector("#toast");
const imageInput = document.querySelector("#listing-image");
const fileNote = document.querySelector("#file-note");
let userCars = readSavedCars();
let activeCars = [...userCars, ...defaultCars];
let toastTimer;
let selectedImage = "";
let loginPollToken = "";
let loginPollTimer;
let signedInPhone = "";

document.addEventListener("error", (event) => {
  const image = event.target;
  if (image instanceof HTMLImageElement && !image.dataset.fallbackApplied) {
    image.dataset.fallbackApplied = "true";
    image.src = FALLBACK_IMAGE;
  }
}, true);

function readSavedCars() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter(isValidSavedCar) : [];
  } catch (error) {
    console.warn("Saqlangan demo e'lonlarni o'qib bo'lmadi.", error);
    return [];
  }
}

function isValidSavedCar(car) {
  return car && typeof car.id === "string" && typeof car.brand === "string" &&
    typeof car.model === "string" && Number.isFinite(Number(car.price)) &&
    typeof car.image === "string";
}

function formatPrice(price) {
  return `${Number(price).toLocaleString("en-US")} <small>$</small>`;
}

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

function carCard(car) {
  const isUserListing = userCars.some((userCar) => userCar.id === car.id);
  return `
    <article class="car-card" tabindex="0" role="button" data-car-id="${escapeHTML(car.id)}" aria-label="${escapeHTML(`${car.brand} ${car.model}, batafsil ma'lumot`) }">
      <div class="car-photo-wrap">
        <img class="car-photo" src="${escapeHTML(car.image)}" alt="${escapeHTML(`${car.brand} ${car.model}`)}" title="${escapeHTML(car.imageCredit || `${car.brand} ${car.model}`)}" loading="lazy">
        <span class="car-label">${isUserListing ? "YANGI E'LON" : "SOTUVDA"}</span>
        <button class="favorite-button" type="button" aria-label="Saralanganlarga qo'shish" aria-pressed="false">♡</button>
      </div>
      <div class="car-info">
        <div class="car-title-row">
          <div><h3 class="car-title">${escapeHTML(`${car.brand} ${car.model}`)}</h3><div class="car-year">${escapeHTML(car.year)} yil</div></div>
          <div class="car-price">${formatPrice(car.price)}</div>
        </div>
        <div class="car-meta">
          <span><b class="meta-icon" aria-hidden="true">↗</b> ${Number(car.mileage).toLocaleString("en-US")} km</span>
          <span><b class="meta-icon" aria-hidden="true">⌖</b> ${escapeHTML(car.city)}</span>
        </div>
      </div>
    </article>`;
}

function renderCars(cars) {
  carGrid.innerHTML = cars.map(carCard).join("");
  carGrid.hidden = cars.length === 0;
  emptyState.hidden = cars.length !== 0;
  const label = cars.length === activeCars.length ? "Barcha avtomobillar" : "Topilgan avtomobillar";
  resultsLabel.innerHTML = `${label} <span>(${cars.length})</span>`;
  listingCount.textContent = String(activeCars.length).padStart(2, "0");
}

function applyFilters() {
  const query = document.querySelector("#search-query").value.trim().toLocaleLowerCase();
  const brand = document.querySelector("#search-brand").value;
  const maxPrice = Number(document.querySelector("#search-price").value) || Infinity;
  const filtered = activeCars.filter((car) => {
    const text = `${car.brand} ${car.model} ${car.city}`.toLocaleLowerCase();
    return (!query || text.includes(query)) &&
      (!brand || car.brand === brand) &&
      Number(car.price) <= maxPrice;
  });
  renderCars(filtered);
  document.querySelector("#cars").scrollIntoView({ behavior: "smooth", block: "start" });
}

function resetFilters() {
  document.querySelector("#search-query").value = "";
  document.querySelector("#search-brand").value = "";
  document.querySelector("#search-price").value = "";
  renderCars(activeCars);
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 2800);
}

function openModal(modal) {
  modal.hidden = false;
  document.body.style.overflow = "hidden";
  const focusable = modal.querySelector("input, button, select, textarea");
  if (focusable) focusable.focus();
}

function closeModal(modal) {
  if (modal.id === "login-modal") stopLoginPolling();
  modal.hidden = true;
  if (!document.querySelector(".modal-backdrop:not([hidden])")) {
    document.body.style.overflow = "";
  }
}

function showCarDetails(car) {
  const detail = document.querySelector("#detail-content");
  detail.innerHTML = `
    <img class="detail-image" src="${escapeHTML(car.image)}" alt="${escapeHTML(`${car.brand} ${car.model}`)}" title="${escapeHTML(car.imageCredit || `${car.brand} ${car.model}`)}">
    <div class="detail-body">
      <span class="detail-kicker">${escapeHTML(car.brand.toLocaleUpperCase())} · ${escapeHTML(car.year)} YIL</span>
      <div class="detail-title-row"><h2 id="detail-title">${escapeHTML(`${car.brand} ${car.model}`)}</h2><div class="detail-price">${formatPrice(car.price)}</div></div>
      <div class="detail-meta"><span>◷ &nbsp;${Number(car.mileage).toLocaleString("en-US")} km</span><span>⌖ &nbsp;${escapeHTML(car.city)}</span><span>Avtomat</span></div>
      <p class="detail-description">${escapeHTML(car.description || "Sotuvchi avtomobil haqida qo'shimcha ma'lumot bermagan.")}</p>
      <button class="button button-yellow detail-contact" type="button">Sotuvchiga qo'ng'iroq qilish <span aria-hidden="true">↗</span></button>
    </div>`;
  detail.querySelector(".detail-contact").addEventListener("click", () => {
    closeModal(document.querySelector("#detail-modal"));
    openLogin();
    showToast("Demo e'lon: sotuvchi bilan bog'lanish hozircha mavjud emas.");
  });
  openModal(document.querySelector("#detail-modal"));
}

function openLogin() {
  stopLoginPolling();
  loginPollToken = "";
  document.querySelector("#login-status").textContent = "";
  document.querySelector("#login-status").style.color = "";
  document.querySelector("#telegram-instructions").hidden = true;
  document.querySelector("#code-step").hidden = true;
  document.querySelector("#login-form").hidden = Boolean(signedInPhone);
  document.querySelector("#login-session").hidden = !signedInPhone;
  document.querySelector("#login-session-label").textContent = signedInPhone
    ? `${signedInPhone} raqami bilan tizimga kirgansiz.`
    : "";
  document.querySelector("#login-phone").value = "";
  document.querySelector("#login-code").value = "";
  openModal(document.querySelector("#login-modal"));
}

function stopLoginPolling() {
  clearInterval(loginPollTimer);
  loginPollTimer = undefined;
}

function setLoginStatus(message, isError) {
  const status = document.querySelector("#login-status");
  status.textContent = message;
  status.style.color = isError ? "#b43535" : "";
}

async function requestJson(url, options) {
  let response;
  try {
    response = await fetch(url, { credentials: "same-origin", ...options });
  } catch (error) {
    throw new Error("Server bilan bog'lanib bo'lmadi. Internet yoki server holatini tekshiring.");
  }
  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error("Serverdan noto'g'ri javob olindi. Keyinroq qayta urinib ko'ring.");
  }
  if (!response.ok) {
    const error = new Error(data.error || "So'rovni bajarib bo'lmadi.");
    error.status = response.status;
    throw error;
  }
  return data;
}

function jsonOptions(body) {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  };
}

async function pollLoginStatus() {
  if (!loginPollToken) return;
  try {
    const data = await requestJson(`/api/auth/status?token=${encodeURIComponent(loginPollToken)}`);
    if (data.status === "code_sent") {
      stopLoginPolling();
      document.querySelector("#telegram-instructions").hidden = true;
      document.querySelector("#code-notice").textContent =
        "Kod Telegram botga yuborildi. Kod 3 daqiqa amal qiladi va bir marta ishlatiladi.";
      document.querySelector("#login-code").focus();
      setLoginStatus("Kod Telegram botga yuborildi.", false);
    } else if (data.status === "failed" || data.status === "expired") {
      stopLoginPolling();
      document.querySelector("#telegram-instructions").hidden = true;
      document.querySelector("#code-step").hidden = true;
      document.querySelector("#login-form").hidden = false;
      loginPollToken = "";
      setLoginStatus(data.message || "Havola muddati tugadi. Qaytadan urinib ko'ring.", true);
    }
  } catch (error) {
    stopLoginPolling();
    document.querySelector("#telegram-instructions").hidden = true;
    document.querySelector("#code-step").hidden = true;
    document.querySelector("#login-form").hidden = false;
    loginPollToken = "";
    document.querySelector("#telegram-wait-status").textContent = error.message;
    setLoginStatus(error.message, true);
  }
}

async function refreshSession() {
  const data = await requestJson("/api/auth/me");
  signedInPhone = data.user ? data.user.phone : "";
  const loginButton = document.querySelector("[data-open-login]");
  loginButton.firstChild.textContent = signedInPhone ? "Hisobim " : "Kirish ";
}

document.querySelector("#search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  applyFilters();
});
document.querySelector("#search-brand").addEventListener("change", applyFilters);
document.querySelector("#search-price").addEventListener("change", applyFilters);
document.querySelector("#reset-filter").addEventListener("click", resetFilters);
document.querySelector("#empty-reset").addEventListener("click", resetFilters);
document.querySelectorAll("[data-open-login]").forEach((button) => button.addEventListener("click", openLogin));

carGrid.addEventListener("click", (event) => {
  const favoriteButton = event.target.closest(".favorite-button");
  if (favoriteButton) {
    const favorite = favoriteButton.classList.toggle("is-favorite");
    favoriteButton.setAttribute("aria-pressed", String(favorite));
    favoriteButton.textContent = favorite ? "♥" : "♡";
    event.stopPropagation();
    return;
  }
  const card = event.target.closest(".car-card");
  if (card) {
    const car = activeCars.find((item) => item.id === card.dataset.carId);
    if (car) showCarDetails(car);
  }
});
carGrid.addEventListener("keydown", (event) => {
  if (event.target.classList.contains("car-card") && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    const car = activeCars.find((item) => item.id === event.target.dataset.carId);
    if (car) showCarDetails(car);
  }
});

document.querySelectorAll("[data-close-modal]").forEach((button) => {
  button.addEventListener("click", () => closeModal(button.closest(".modal-backdrop")));
});
document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) closeModal(backdrop);
  });
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    document.querySelectorAll(".modal-backdrop:not([hidden])").forEach(closeModal);
  }
});

document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = document.querySelector("#send-code");
  const telegramWindow = window.open("about:blank", "_blank");
  if (telegramWindow) telegramWindow.opener = null;
  submitButton.disabled = true;
  setLoginStatus("", false);
  try {
    const data = await requestJson("/api/auth/start", jsonOptions({
      phone: document.querySelector("#login-phone").value
    }));
    loginPollToken = data.pollToken;
    document.querySelector("#telegram-link").href = data.botUrl;
    if (telegramWindow) telegramWindow.location.replace(data.botUrl);
    document.querySelector("#telegram-instructions").hidden = false;
    document.querySelector("#code-step").hidden = false;
    document.querySelector("#login-form").hidden = true;
    document.querySelector("#telegram-wait-status").textContent =
      telegramWindow
        ? "Telegram botda Start tugmasini bosing. Saytga qaytgach, shu yerda kodni kiriting."
        : "Telegram oynasi bloklandi. Havolani bosing, botda Start ni bosing, keyin shu yerda kodni kiriting.";
    setLoginStatus("", false);
    await pollLoginStatus();
    if (loginPollToken) loginPollTimer = setInterval(pollLoginStatus, 2000);
  } catch (error) {
    if (telegramWindow && !telegramWindow.closed) telegramWindow.close();
    setLoginStatus(error.message, true);
  } finally {
    submitButton.disabled = false;
  }
});
document.querySelector("#code-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await requestJson("/api/auth/verify", jsonOptions({
      token: loginPollToken,
      code: document.querySelector("#login-code").value.trim()
    }));
    await refreshSession();
    document.querySelector("#code-step").hidden = true;
    document.querySelector("#login-session").hidden = false;
    document.querySelector("#login-session-label").textContent =
      `${signedInPhone} raqami bilan tizimga muvaffaqiyatli kirdingiz.`;
    setLoginStatus("Tizimga muvaffaqiyatli kirdingiz.", false);
    loginPollToken = "";
  } catch (error) {
    if (error.status === 425) {
      setLoginStatus(error.message, true);
      return;
    }
    if ([409, 410, 429].includes(error.status)) {
      document.querySelector("#code-step").hidden = true;
      document.querySelector("#login-form").hidden = false;
      loginPollToken = "";
    }
    setLoginStatus(error.message, true);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#logout-button").addEventListener("click", async () => {
  try {
    await requestJson("/api/auth/logout", jsonOptions({}));
    signedInPhone = "";
    document.querySelector("[data-open-login]").firstChild.textContent = "Kirish ";
    openLogin();
    showToast("Tizimdan xavfsiz chiqdingiz.");
  } catch (error) {
    setLoginStatus(error.message, true);
  }
});

imageInput.addEventListener("change", () => {
  const file = imageInput.files && imageInput.files[0];
  if (!file) {
    selectedImage = "";
    fileNote.textContent = "Rasm tanlash (JPG, PNG)";
    return;
  }
  if (!file.type.startsWith("image/")) {
    imageInput.value = "";
    selectedImage = "";
    fileNote.textContent = "Rasm tanlash (JPG, PNG)";
    showToast("Iltimos, rasm faylini tanlang.");
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    imageInput.value = "";
    selectedImage = "";
    fileNote.textContent = "Rasm tanlash (JPG, PNG)";
    showToast("Rasm hajmi 2 MB dan oshmasligi kerak.");
    return;
  }
  const reader = new FileReader();
  reader.addEventListener("load", () => {
    selectedImage = String(reader.result);
    fileNote.textContent = file.name;
  });
  reader.addEventListener("error", () => showToast("Rasmni o'qishda xatolik yuz berdi."));
  reader.readAsDataURL(file);
});

document.querySelector("#listing-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const car = {
    id: `user-${Date.now()}`,
    brand: document.querySelector("#listing-brand").value,
    model: document.querySelector("#listing-model").value.trim(),
    year: Number(document.querySelector("#listing-year").value),
    price: Number(document.querySelector("#listing-price").value),
    mileage: Number(document.querySelector("#listing-mileage").value),
    city: document.querySelector("#listing-city").value.trim(),
    description: document.querySelector("#listing-description").value.trim(),
    image: selectedImage || "https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?auto=format&fit=crop&w=900&q=82"
  };
  userCars.unshift(car);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(userCars));
  } catch (error) {
    userCars.shift();
    showToast("E'lonni saqlab bo'lmadi. Brauzer xotirasini tekshiring.");
    console.error("Demo e'lonni saqlashda xatolik.", error);
    return;
  }
  activeCars = [...userCars, ...defaultCars];
  renderCars(activeCars);
  event.currentTarget.reset();
  selectedImage = "";
  fileNote.textContent = "Rasm tanlash (JPG, PNG)";
  document.querySelector("#cars").scrollIntoView({ behavior: "smooth", block: "start" });
  showToast("E'loningiz demo rejimda joylashtirildi!");
});

imageInput.closest(".form-image-field").addEventListener("click", (event) => {
  if (event.target !== imageInput) imageInput.click();
});

const yearSelect = document.querySelector("#listing-year");
for (let year = new Date().getFullYear(); year >= 1990; year -= 1) {
  const option = document.createElement("option");
  option.value = String(year);
  option.textContent = String(year);
  yearSelect.append(option);
}

const menuToggle = document.querySelector(".menu-toggle");
menuToggle.addEventListener("click", () => {
  const open = menuToggle.getAttribute("aria-expanded") !== "true";
  menuToggle.setAttribute("aria-expanded", String(open));
  document.querySelector(".main-nav").classList.toggle("is-open", open);
});
document.querySelectorAll(".main-nav a").forEach((link) => {
  link.addEventListener("click", () => {
    document.querySelector(".main-nav").classList.remove("is-open");
    menuToggle.setAttribute("aria-expanded", "false");
  });
});

document.querySelector("#current-year").textContent = String(new Date().getFullYear());
renderCars(activeCars);
refreshSession().catch((error) => console.error("Kirish sessiyasini tekshirib bo'lmadi.", error));
