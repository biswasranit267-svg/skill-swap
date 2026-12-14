// SkillSwap Interactive Application Logic

const STORAGE_KEY = 'skillswap_platform_state_v2';

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    const base = createDefaultState();
    return {
      ...base,
      ...parsed,
      members: Array.isArray(parsed.members) && parsed.members.length ? parsed.members : base.members,
      skills: Array.isArray(parsed.skills) && parsed.skills.length ? parsed.skills : base.skills,
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : base.sessions,
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : base.transactions,
    };
  } catch {
    return createDefaultState();
  }
}

let state = loadState();
let activeBookingSkillId = null;
let deskSelectedSkillId = 'skill-java';
let activeRoomSessionId = null;
let roomTimerInterval = null;
let roomSeconds = 0;
let selectedRating = 5;
let activeSessTab = 'upcoming';
let onlySwapMatches = false;
let pendingBuyPackId = null;
let pendingPurchaseToken = null;

// Carousel & Animation state
let carouselPage = 0;
let carouselTotalPages = 1;
let carouselAutoTimer = null;
let carouselPaused = false;
let lastRenderedCredits = null;
let lastRenderedTxCount = null;
let statsAnimatedOnce = false;

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function getActiveMember() {
  return state.members.find((m) => m.id === state.activeMemberId) || state.members[0];
}

function getMemberById(id) {
  return state.members.find((m) => m.id === id);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNowLabel() {
  return new Date().toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function parseSlotTimestamp(dateStr, time24) {
  if (!dateStr || !time24) return NaN;
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = time24.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

function isSlotPast(slot) {
  const ts = parseSlotTimestamp(slot.date, slot.time);
  return Number.isNaN(ts) || ts <= Date.now();
}

function recalcSkillOpenSlots(skill) {
  if (!Array.isArray(skill.timeSlots)) return;
  const openCount = skill.timeSlots.filter((sl) => !sl.occupied && !isSlotPast(sl)).length;
  skill.slots = openCount;
}

function getActiveLearnerBookings(memberId) {
  return state.sessions.filter(
    (s) => s.learnerId === memberId && s.status !== 'Completed' && s.status !== 'Cancelled'
  );
}

function getMemberSessions(memberId) {
  return state.sessions.filter(
    (s) => s.learnerId === memberId || s.mentorId === memberId
  );
}

function getSkillIconMarkup(iconType) {
  const icons = {
    code: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m8 9-4 3 4 3M16 9l4 3-4 3M13.5 6l-3 12"/></svg>',
    python: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3c-3 0-4 1.3-4 3v2h5v1H7c-2 0-3 1.5-3 3.5S5 16 7 16h1v-2c0-1.7 1.3-3 3-3h5c1.5 0 2.5-1 2.5-2.5V6c0-1.7-1.2-3-4-3h-2.5Z"/><circle cx="10" cy="5.5" r="0.8" fill="currentColor"/><path d="M12 21c3 0 4-1.3 4-3v-2h-5v-1h6c2 0 3-1.5 3-3.5S19 8 17 8h-1v2c0 1.7-1.3 3-3 3H8c-1.5 0-2.5 1-2.5 2.5V18c0 1.7 1.2 3 4 3h2.5Z"/></svg>',
    html: '<span style="font-weight:800;font-size:1rem;">5</span>',
    figma: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 3h6a3 3 0 0 1 0 6H9V3Z"/><path d="M9 9h6a3 3 0 0 1 0 6H9V9Z"/><path d="M9 15h3a3 3 0 1 1-3 3v-3Z"/><circle cx="15" cy="12" r="2.2"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M4 19V5M4 19h16M8 15v-3M12 15V8M16 15v-5M20 15V6"/></svg>',
    react: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="2" fill="currentColor"/><ellipse cx="12" cy="12" rx="9" ry="3.8"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(120 12 12)"/></svg>',
  };
  return icons[iconType] || icons.code;
}

function getLevelClass(level) {
  if (level === 'Beginner') return 'level-beginner';
  if (level === 'Intermediate') return 'level-intermediate';
  return 'level-advanced';
}

function getMemberTeachingOffers(member) {
  return state.skills.filter((s) => s.mentorId === member.id || s.mentorRoll === member.rollNo);
}

function doesMentorMatchUserOffers(skill) {
  const member = getActiveMember();
  const myTitles = getMemberTeachingOffers(member).map((o) => o.title.toLowerCase());
  return (skill.swapWants || []).some((want) =>
    myTitles.some((mine) => mine.includes(want.toLowerCase()) || want.toLowerCase().includes(mine))
  );
}

function showToast(message, isError = false) {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  toast.className = isError ? 'toast toast-error' : 'toast';
  const icon = isError ? '⚠' : '✓';
  toast.innerHTML = `<span aria-hidden="true">${icon}</span><span>${escapeHtml(message)}</span>`;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3800);
}

function recordTransaction({ memberId, title, type, amount, packageName, mode, dedupKey }) {
  if (dedupKey && state.transactions.some((tx) => tx.dedupKey === dedupKey)) {
    return false;
  }
  state.transactions.unshift({
    id: `tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    dedupKey: dedupKey || null,
    memberId,
    title,
    type,
    packageName: packageName || mode,
    amount,
    date: formatNowLabel(),
    mode,
  });
  return true;
}

function generateUniqueBookingId() {
  let candidate;
  do {
    const rand = Math.floor(1000 + Math.random() * 9000);
    candidate = `BK-2612-${rand}`;
  } while (state.sessions.some((s) => s.bookingId === candidate));
  return candidate;
}

/* ==================== THEME & NAVIGATION ==================== */
function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  document.getElementById('sunIcon').classList.toggle('hidden', theme === 'dark');
  document.getElementById('moonIcon').classList.toggle('hidden', theme !== 'dark');
  saveState();
}

function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.view-section').forEach((sec) => {
    sec.classList.toggle('active', sec.id === `view-${viewName}`);
  });
  document.querySelectorAll('.nav-item[data-nav]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === viewName);
  });
  closeMobileSidebar();
  saveState();
  renderAll();
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      document.querySelectorAll(`#view-${viewName} .reveal-on-scroll`).forEach((el) => {
        el.classList.add('is-visible');
        if (el.id === 'statsStrip') animateStatsStrip();
      });
    });
  }
}

function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarBackdrop').classList.remove('open');
}

/* ==================== CORE BOOKING VALIDATION & CREATION ==================== */
function validateAndCreateBooking({ skillId, slotId, mode = 'credits', offeredSkill = '', note = '' }) {
  const member = getActiveMember();
  const skill = state.skills.find((s) => s.id === skillId);
  if (!skill) {
    return { ok: false, error: 'Selected skill offer could not be found.' };
  }

  // 1. Prevent booking own skill offer
  if (skill.mentorId === member.id || skill.mentorRoll === member.rollNo) {
    return { ok: false, error: 'You cannot book your own skill offer.' };
  }

  // 2. Maximum 3 active bookings per learner
  const activeLearnerBookings = getActiveLearnerBookings(member.id);
  if (activeLearnerBookings.length >= 3) {
    return {
      ok: false,
      error: 'Maximum 3 active bookings allowed per learner. Cancel or complete an active session first.',
    };
  }

  // 3. Slot existence & availability checks
  const slot = (skill.timeSlots || []).find((sl) => sl.id === slotId);
  if (!slot) {
    return { ok: false, error: 'Please select a valid date and time slot.' };
  }

  if (isSlotPast(slot)) {
    return { ok: false, error: 'Cannot book a past time slot. Please choose an upcoming slot.' };
  }

  const slotBookedElsewhere = state.sessions.some(
    (s) =>
      s.status !== 'Cancelled' &&
      s.mentorId === skill.mentorId &&
      s.date === slot.date &&
      s.time === slot.time
  );
  if (slot.occupied || slotBookedElsewhere) {
    return { ok: false, error: 'This mentor slot is already occupied. Please select another available slot.' };
  }

  // 4. Prevent overlapping sessions for the active member
  const reqStart = parseSlotTimestamp(slot.date, slot.time);
  const reqEnd = reqStart + skill.duration * 60000;
  const overlapping = getMemberSessions(member.id).find((s) => {
    if (s.status === 'Cancelled' || s.status === 'Completed' || !s.date || !s.time) return false;
    const sStart = parseSlotTimestamp(s.date, s.time);
    const sEnd = sStart + (s.duration || 60) * 60000;
    return reqStart < sEnd && reqEnd > sStart;
  });

  if (overlapping) {
    return {
      ok: false,
      error: `Overlapping session detected: "${overlapping.title}" (${overlapping.dateLabel}). Please pick a different time.`,
    };
  }

  // 5. Sufficient credits check
  if (mode === 'credits' && member.credits < skill.credits) {
    return {
      ok: false,
      error: `Insufficient credits! You need ${skill.credits} credits, but your balance is ${member.credits}. Buy demo credits or try a 1-on-1 swap.`,
    };
  }

  // 6. Execute booking atomically
  const bookingId = generateUniqueBookingId();
  const dateLabel = formatSlotLabel(slot.date, slot.time);
  let modeLabel = '';
  let creditsCost = 0;

  if (mode === 'credits') {
    creditsCost = skill.credits;
    member.credits -= skill.credits;
    modeLabel = `Credits (${skill.credits})`;
    recordTransaction({
      memberId: member.id,
      title: `Booked ${skill.title} with ${skill.mentor}`,
      type: 'booking',
      packageName: bookingId,
      amount: -skill.credits,
      mode: 'Session Booking',
      dedupKey: `booking-${bookingId}`,
    });
  } else {
    modeLabel = `Swap (${offeredSkill})`;
    recordTransaction({
      memberId: member.id,
      title: `Direct Swap: ${skill.title} ↔ ${offeredSkill}`,
      type: 'swap',
      packageName: bookingId,
      amount: 0,
      mode: '1-on-1 Peer Swap (0 Credits)',
      dedupKey: `swap-${bookingId}`,
    });
  }

  slot.occupied = true;
  recalcSkillOpenSlots(skill);

  const sessionObj = {
    id: `sess-${Date.now()}-${Math.floor(Math.random() * 100)}`,
    bookingId,
    skillId: skill.id,
    slotId: slot.id,
    learnerId: member.id,
    learnerName: member.name,
    mentorId: skill.mentorId,
    mentorName: skill.mentor,
    title: skill.title,
    peerName: skill.mentor,
    peerInitials: skill.mentorInitials,
    role: 'learning',
    mode: modeLabel,
    creditsCost,
    date: slot.date,
    time: slot.time,
    dateLabel,
    duration: skill.duration,
    status: 'Booked',
    refunded: false,
    payoutSettled: mode !== 'credits',
    iconType: skill.iconType,
    notes: note || `1-on-1 peer session on ${skill.title}`,
    chat: [
      {
        sender: skill.mentor,
        text: `Confirmed ${skill.title} (${bookingId}) for ${dateLabel}. Looking forward to our session!`,
        time: 'Just now',
      },
    ],
  };

  state.sessions.unshift(sessionObj);
  saveState();
  renderAll();
  return { ok: true, session: sessionObj };
}

/* ==================== RENDERING: HEADER, SIDEBAR & MEMBERS ==================== */
function renderHeaderAndSidebarStats() {
  const member = getActiveMember();
  document.getElementById('sidebarAvatar').textContent = member.initials;
  document.getElementById('sidebarUserName').textContent = member.name;
  document.getElementById('sidebarUserRoll').textContent = `Roll No. ${member.rollNo}`;
  document.getElementById('sidebarCredits').textContent = member.credits;

  document.getElementById('topbarAvatar').textContent = member.initials;
  document.getElementById('topbarUserName').textContent = member.firstName;
  document.getElementById('menuUserName').textContent = member.name;
  document.getElementById('menuUserMeta').textContent = `Roll No. ${member.rollNo} · ${member.department}`;
  document.getElementById('menuCredits').textContent = member.credits;
  document.getElementById('heroRollBadge').textContent = `Roll No. ${member.rollNo}`;

  document.getElementById('walletCardCredits').textContent = member.credits;
  document.getElementById('walletDetailBalance').textContent = member.credits;
  document.getElementById('buyCreditsBalance').textContent = member.credits;
  document.getElementById('deskWalletBalance').textContent = member.credits;
  document.getElementById('deskActiveBookingsCount').textContent = getActiveLearnerBookings(member.id).length;

  const prevCredits = lastRenderedCredits;
  if (prevCredits !== null && prevCredits !== member.credits && !prefersReducedMotion() && typeof requestAnimationFrame === 'function') {
    document.querySelectorAll('.wallet-balance').forEach((el) => {
      el.classList.remove('balance-bump');
      void el.offsetWidth;
      el.classList.add('balance-bump');
    });
    const targets = [
      document.getElementById('walletCardCredits'),
      document.getElementById('walletDetailBalance'),
      document.getElementById('buyCreditsBalance'),
    ].filter(Boolean);
    const startTime = performance.now();
    const duration = 420;
    function tweenCredits(now) {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const currentVal = Math.round(prevCredits + (member.credits - prevCredits) * eased);
      targets.forEach((el) => { el.textContent = currentVal; });
      if (t < 1) requestAnimationFrame(tweenCredits);
    }
    requestAnimationFrame(tweenCredits);
  }
  lastRenderedCredits = member.credits;

  document.getElementById('walletHoursTaught').textContent = `${member.hoursTaught} hrs`;
  document.getElementById('walletHoursLearned').textContent = `${member.hoursLearned} hrs`;

  const memberSelect = document.getElementById('demoMemberSelect');
  memberSelect.innerHTML = state.members
    .map(
      (m) =>
        `<option value="${escapeHtml(m.id)}" ${m.id === member.id ? 'selected' : ''}>${escapeHtml(m.name)} (${escapeHtml(m.rollNo)}) · ${m.credits} Cr</option>`
    )
    .join('');

  const memberUpcoming = getMemberSessions(member.id).filter(
    (s) => s.status !== 'Completed' && s.status !== 'Cancelled'
  ).length;
  document.getElementById('navSessionsCount').textContent = memberUpcoming;
  document.getElementById('navSwapCount').textContent = state.peerRequests.length;

  const pendingIncoming = state.incomingRequests.filter(
    (r) => r.status === 'pending' && (!r.targetMentorId || r.targetMentorId === member.id)
  ).length;
  document.getElementById('navMentorDot').classList.toggle('hidden', pendingIncoming === 0);

  const unreadNotifs = state.notifications.filter((n) => n.unread).length;
  const badge = document.getElementById('notifCount');
  badge.textContent = unreadNotifs;
  badge.classList.toggle('hidden', unreadNotifs === 0);
}

/* ==================== RENDERING: HOME & MARKETPLACE ==================== */
function getFilteredSkills() {
  const cat = document.getElementById('categoryFilter').value;
  const lvl = document.getElementById('levelFilter').value;
  const sort = document.getElementById('sortFilter').value;
  const qHome = document.getElementById('homeSearchInput').value.trim().toLowerCase();
  const qGlobal = document.getElementById('globalSearchInput').value.trim().toLowerCase();
  const query = qHome || qGlobal;

  let list = state.skills.filter((skill) => {
    recalcSkillOpenSlots(skill);
    if (cat !== 'all' && skill.category !== cat) return false;
    if (lvl !== 'all' && skill.level !== lvl) return false;
    if (onlySwapMatches && !doesMentorMatchUserOffers(skill)) return false;
    if (query) {
      const hay = `${skill.title} ${skill.mentor} ${skill.category} ${(skill.swapWants || []).join(' ')}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (sort === 'rating') {
    list.sort((a, b) => b.rating - a.rating || b.reviews - a.reviews);
  } else if (sort === 'credits-asc') {
    list.sort((a, b) => a.credits - b.credits);
  } else if (sort === 'slots-desc') {
    list.sort((a, b) => b.slots - a.slots);
  } else if (sort === 'swap-match') {
    list.sort((a, b) => Number(doesMentorMatchUserOffers(b)) - Number(doesMentorMatchUserOffers(a)));
  }

  return list;
}

function buildSkillCardHtml(skill, index = 0) {
  const member = getActiveMember();
  const isOwn = skill.mentorId === member.id || skill.mentorRoll === member.rollNo;
  const isFull = skill.slots <= 0;
  const isSwapMatch = !isOwn && doesMentorMatchUserOffers(skill);
  const swapWantsText =
    skill.swapWants && skill.swapWants.length
      ? `⇄ Wants: ${escapeHtml(skill.swapWants.join(', '))}`
      : 'Open to 1-on-1 swaps';

  return `
    <article class="skill-card skill-card-animate" style="--stagger-delay: ${Math.min(index, 6) * 55}ms; background-image: ${skill.cardTint || 'none'}">
      <div class="skill-card-top">
        <div class="skill-icon-badge" style="background: ${skill.iconBg}">
          ${getSkillIconMarkup(skill.iconType)}
        </div>
        <div class="skill-title-wrap">
          <div class="skill-title-row">
            <h3 class="skill-title">${escapeHtml(skill.title)}</h3>
            <span class="level-pill ${getLevelClass(skill.level)}">${escapeHtml(skill.level)}</span>
          </div>
          <div class="skill-mentor">by ${escapeHtml(skill.mentor)}${isOwn ? ' (You)' : ''}</div>
          <div class="skill-rating">
            <span><span class="star-gold">★</span> ${skill.rating.toFixed(1)} (${skill.reviews})</span>
            ${isSwapMatch ? '<span class="swap-badge">⇄ Swap Match</span>' : ''}
            ${isOwn ? '<span class="swap-badge">Your Offer</span>' : ''}
          </div>
        </div>
      </div>

      <div class="skill-swap-wants">${swapWantsText}</div>

      <div class="skill-meta-row">
        <span>🕒 ${skill.duration} min</span>
        <span>🪙 ${skill.credits} ${skill.credits === 1 ? 'credit' : 'credits'}</span>
        <span>👥 ${skill.slots} ${skill.slots === 1 ? 'slot' : 'slots'}</span>
      </div>

      <button
        class="skill-book-btn"
        data-book-skill="${escapeHtml(skill.id)}"
        ${isFull || isOwn ? 'disabled' : ''}
      >
        ${isOwn ? 'Your Skill Offer' : isFull ? '⊘ Fully Booked' : 'Book / Swap →'}
      </button>
    </article>
  `;
}

function getCarouselCardsPerView() {
  if (typeof window === 'undefined') return 3;
  if (window.innerWidth <= 560) return 1;
  if (window.innerWidth <= 960) return 2;
  return 3;
}

function buildSkeletonCardHtml() {
  return `
    <div class="skeleton-card" aria-hidden="true">
      <div class="skill-card-top">
        <div class="skeleton-box"></div>
        <div style="flex:1;display:flex;flex-direction:column;gap:8px;">
          <div class="skeleton-line med"></div>
          <div class="skeleton-line short"></div>
        </div>
      </div>
      <div class="skeleton-line"></div>
      <div class="skeleton-line med"></div>
      <div class="skeleton-line skeleton-btn"></div>
    </div>
  `;
}

function showBriefSkeletonIfNeeded(container, count = 3) {
  if (!container || prefersReducedMotion()) return false;
  container.innerHTML = Array.from({ length: count }, buildSkeletonCardHtml).join('');
  return true;
}

function updateCarouselUI() {
  const track = document.getElementById('homeSkillsGrid');
  const dotsWrap = document.getElementById('carouselDots');
  const prevBtn = document.getElementById('carouselPrevBtn');
  const nextBtn = document.getElementById('carouselNextBtn');
  if (!track || !dotsWrap) return;

  const cards = track.querySelectorAll('.skill-card');
  const perView = getCarouselCardsPerView();
  const total = cards.length;
  carouselTotalPages = Math.max(1, Math.ceil(total / perView));

  if (carouselPage >= carouselTotalPages) carouselPage = 0;
  if (carouselPage < 0) carouselPage = carouselTotalPages - 1;

  const maxStart = Math.max(0, total - perView);
  const startIndex = Math.min(carouselPage * perView, maxStart);

  if (cards.length > 0 && typeof cards[0].getBoundingClientRect === 'function') {
    const cardWidth = cards[0].getBoundingClientRect().width;
    const step = cardWidth > 0 ? cardWidth + 14 : 0;
    track.style.transform = step > 0 ? `translate3d(-${startIndex * step}px, 0, 0)` : 'translate3d(0, 0, 0)';
  } else {
    track.style.transform = 'translate3d(0, 0, 0)';
  }

  if (prevBtn && nextBtn) {
    const singlePage = carouselTotalPages <= 1;
    prevBtn.disabled = singlePage;
    nextBtn.disabled = singlePage;
  }

  dotsWrap.innerHTML = Array.from({ length: carouselTotalPages }, (_, idx) =>
    `<button type="button" class="carousel-dot ${idx === carouselPage ? 'active' : ''}" data-carousel-dot="${idx}" aria-label="Show skill slide ${idx + 1}" aria-selected="${idx === carouselPage}"></button>`
  ).join('');
}

function goToCarouselPage(pageIndex) {
  if (carouselTotalPages <= 1) return;
  carouselPage = ((pageIndex % carouselTotalPages) + carouselTotalPages) % carouselTotalPages;
  updateCarouselUI();
}

function startCarouselAutoPlay() {
  stopCarouselAutoPlay();
  if (prefersReducedMotion()) return;
  carouselAutoTimer = setInterval(() => {
    if (!carouselPaused && state.activeView === 'home' && carouselTotalPages > 1) {
      goToCarouselPage(carouselPage + 1);
    }
  }, 5000);
}

function stopCarouselAutoPlay() {
  if (carouselAutoTimer) {
    clearInterval(carouselAutoTimer);
    carouselAutoTimer = null;
  }
}

function renderMarketplaceGrids() {
  const member = getActiveMember();
  const filtered = getFilteredSkills();
  const homeList = filtered.filter((s) => s.mentorId !== member.id && s.mentorRoll !== member.rollNo);
  const homeGrid = document.getElementById('homeSkillsGrid');
  const fullGrid = document.getElementById('fullMarketplaceGrid');

  if (homeList.length === 0) {
    homeGrid.innerHTML = '<div class="empty-state">No matching peer skills found. Try clearing filters!</div>';
    homeGrid.style.transform = 'translate3d(0, 0, 0)';
  } else {
    homeGrid.innerHTML = homeList.map((s, idx) => buildSkillCardHtml(s, idx)).join('');
  }

  carouselPage = 0;
  updateCarouselUI();

  if (filtered.length === 0) {
    fullGrid.innerHTML = '<div class="empty-state">No matching skills found. Try clearing filters or post what you want to learn!</div>';
  } else {
    fullGrid.innerHTML = filtered.map((s, idx) => buildSkillCardHtml(s, idx)).join('');
  }

  document.getElementById('mktOffersCount').textContent = state.skills.length;
}

function renderPeerRequests() {
  const grid = document.getElementById('peerRequestsGrid');
  document.getElementById('mktRequestsCount').textContent = state.peerRequests.length;

  if (state.peerRequests.length === 0) {
    grid.innerHTML = '<div class="empty-state">All peer requests have been matched! Post a new learning request above.</div>';
    return;
  }

  grid.innerHTML = state.peerRequests
    .map(
      (req) => `
    <article class="request-card">
      <div class="request-head">
        <div class="peer-badge">
          <div class="peer-avatar">${escapeHtml(req.initials)}</div>
          <div>
            <strong>${escapeHtml(req.student)}</strong>
            <div class="skill-mentor">${escapeHtml(req.rollNo)} · ${escapeHtml(req.postedAgo)}</div>
          </div>
        </div>
        <span class="level-pill ${getLevelClass(req.level)}">${escapeHtml(req.level)}</span>
      </div>

      <div class="swap-exchange-box">
        <div>
          <span>Wants to learn</span>
          <strong>${escapeHtml(req.wantsToLearn)}</strong>
        </div>
        <div class="swap-arrow">⇄</div>
        <div>
          <span>Can teach in return</span>
          <strong>${escapeHtml(req.canTeachInReturn)}</strong>
        </div>
      </div>

      <p style="margin:0;font-size:0.83rem;color:var(--text-secondary)">${escapeHtml(req.note)}</p>

      <div class="session-card-actions">
        <span style="font-size:0.78rem;font-weight:600;color:var(--text-muted)">🕒 ${req.duration} min · Earn +${req.rewardCredits} Credits or Swap</span>
        <button class="btn-primary-dark" data-accept-peer-req="${escapeHtml(req.id)}">Teach &amp; Connect →</button>
      </div>
    </article>
  `
    )
    .join('');
}

/* ==================== RENDERING: DEDICATED BOOK A SESSION DESK ==================== */
function renderBookingDesk() {
  const member = getActiveMember();
  const cat = document.getElementById('deskCategoryFilter').value;
  const lvl = document.getElementById('deskLevelFilter').value;
  const query = document.getElementById('deskSearchInput').value.trim().toLowerCase();

  const filteredOffers = state.skills.filter((skill) => {
    recalcSkillOpenSlots(skill);
    if (cat !== 'all' && skill.category !== cat) return false;
    if (lvl !== 'all' && skill.level !== lvl) return false;
    if (query) {
      const hay = `${skill.title} ${skill.mentor} ${skill.category}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (!filteredOffers.some((s) => s.id === deskSelectedSkillId) && filteredOffers.length > 0) {
    deskSelectedSkillId = filteredOffers[0].id;
  }

  const offersGrid = document.getElementById('deskOffersList');
  if (filteredOffers.length === 0) {
    offersGrid.innerHTML = '<div class="empty-state">No mentors match your filter criteria.</div>';
  } else {
    offersGrid.innerHTML = filteredOffers
      .map((skill) => {
        const isOwn = skill.mentorId === member.id || skill.mentorRoll === member.rollNo;
        const isSelected = skill.id === deskSelectedSkillId;
        return `
        <article class="desk-offer-card ${isSelected ? 'selected' : ''} ${isOwn ? 'own-offer' : ''}">
          <div class="skill-card-top">
            <div class="skill-icon-badge" style="background:${skill.iconBg}">
              ${getSkillIconMarkup(skill.iconType)}
            </div>
            <div class="skill-title-wrap">
              <div class="skill-title-row">
                <h3 class="skill-title">${escapeHtml(skill.title)}</h3>
                <span class="level-pill ${getLevelClass(skill.level)}">${escapeHtml(skill.level)}</span>
              </div>
              <div class="skill-mentor">${escapeHtml(skill.mentor)} · Roll ${escapeHtml(skill.mentorRoll)}</div>
              <div class="skill-rating">
                <span><span class="star-gold">★</span> ${skill.rating.toFixed(1)} (${skill.reviews})</span>
                ${isOwn ? '<span class="swap-badge">Your Offer</span>' : ''}
              </div>
            </div>
          </div>

          <div class="skill-meta-row">
            <span>🕒 ${skill.duration} min</span>
            <span>🪙 ${skill.credits} Cr</span>
            <span>📅 ${skill.slots} open slots</span>
          </div>

          <button type="button" class="${isSelected ? 'btn-primary-dark' : 'btn-secondary-outline'}" data-select-desk-skill="${escapeHtml(skill.id)}">
            ${isSelected ? '✓ Selected in Form' : isOwn ? 'Preview Own Offer' : 'Book Session →'}
          </button>
        </article>
      `;
      })
      .join('');
  }

  // Populate step-by-step dropdowns
  const skillSelect = document.getElementById('deskSkillSelect');
  const uniqueTitles = [...new Set(state.skills.map((s) => s.title))];
  const currentSkill = state.skills.find((s) => s.id === deskSelectedSkillId) || state.skills[0];

  skillSelect.innerHTML = uniqueTitles
    .map(
      (t) => `<option value="${escapeHtml(t)}" ${currentSkill && t === currentSkill.title ? 'selected' : ''}>${escapeHtml(t)}</option>`
    )
    .join('');

  const matchingMentors = state.skills.filter((s) => currentSkill && s.title === currentSkill.title);
  const mentorSelect = document.getElementById('deskMentorSelect');
  mentorSelect.innerHTML = matchingMentors
    .map((s) => {
      const ownTag = s.mentorId === member.id || s.mentorRoll === member.rollNo ? ' [Your Own Offer]' : '';
      return `<option value="${escapeHtml(s.id)}" ${s.id === currentSkill.id ? 'selected' : ''}>${escapeHtml(s.mentor)} (★ ${s.rating.toFixed(1)} · ${s.credits} Cr)${ownTag}</option>`;
    })
    .join('');

  const slotSelect = document.getElementById('deskSlotSelect');
  if (currentSkill && Array.isArray(currentSkill.timeSlots)) {
    const firstAvailable = currentSkill.timeSlots.find((sl) => !isSlotPast(sl) && !sl.occupied);
    slotSelect.innerHTML = currentSkill.timeSlots
      .map((sl) => {
        const past = isSlotPast(sl);
        const label = formatSlotLabel(sl.date, sl.time);
        const tag = past ? ' (Past Slot)' : sl.occupied ? ' (Occupied)' : ' (Available)';
        const isDefault = firstAvailable && firstAvailable.id === sl.id;
        return `<option value="${escapeHtml(sl.id)}" ${isDefault ? 'selected' : ''}>${escapeHtml(label)}${tag}</option>`;
      })
      .join('');
  }

  const summaryEl = document.getElementById('deskSessionSummary');
  if (currentSkill) {
    const remaining = member.credits - currentSkill.credits;
    const isOwn = currentSkill.mentorId === member.id || currentSkill.mentorRoll === member.rollNo;
    summaryEl.innerHTML = `
      <div class="desk-summary-row"><span>Skill &amp; Difficulty</span><strong>${escapeHtml(currentSkill.title)} (${escapeHtml(currentSkill.level)})</strong></div>
      <div class="desk-summary-row"><span>Mentor</span><strong>${escapeHtml(currentSkill.mentor)} (★ ${currentSkill.rating.toFixed(1)})</strong></div>
      <div class="desk-summary-row"><span>Duration</span><strong>${currentSkill.duration} minutes</strong></div>
      <div class="desk-summary-row"><span>Credit Cost</span><strong>${currentSkill.credits} Credits</strong></div>
      <div class="desk-summary-row"><span>Wallet After Booking</span><strong style="color:${remaining < 0 ? '#dc2626' : '#0d8f58'}">${remaining} Credits</strong></div>
      ${isOwn ? '<div style="color:#dc2626;font-weight:600;margin-top:4px;">Note: You cannot book your own skill offer.</div>' : ''}
    `;
  }
}

/* ==================== RENDERING: BUY CREDITS (DEMO ONLY) ==================== */
function renderBuyCreditsView() {
  const grid = document.getElementById('buyCreditsGrid');
  grid.innerHTML = CREDIT_PACKAGES.map(
    (pkg) => `
    <article class="package-card ${pkg.featured ? 'package-featured' : ''}">
      <div>
        <span class="package-badge">${escapeHtml(pkg.badge)}</span>
        <div class="package-credits">${pkg.credits} Credits</div>
        <h3 class="package-name">${escapeHtml(pkg.name)}</h3>
        <p class="package-tagline">${escapeHtml(pkg.tagline)}</p>
      </div>

      <ul class="package-perks">
        ${pkg.perks.map((p) => `<li>✓ ${escapeHtml(p)}</li>`).join('')}
      </ul>

      <div>
        <div class="package-demo-price">
          <span>Demo Pack</span>
          <span>₹0 · Instant Demo Credit</span>
        </div>
        <button class="btn-primary-dark" style="width:100%;margin-top:10px;" data-buy-pack="${escapeHtml(pkg.id)}">
          Buy Now →
        </button>
      </div>
    </article>
  `
  ).join('');
}

function openBuyCreditsModal(packId) {
  const pkg = CREDIT_PACKAGES.find((p) => p.id === packId);
  if (!pkg) return;

  const member = getActiveMember();
  pendingBuyPackId = packId;
  pendingPurchaseToken = `purchase-${member.id}-${packId}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  document.getElementById('buyModalTitle').textContent = pkg.fullName;
  document.getElementById('buyModalBody').innerHTML = `
    <div class="demo-only-pill">🧪 Demo-Only Purchase — No real payment or card details required</div>
    <div class="desk-summary-box">
      <div class="desk-summary-row"><span>Student</span><strong>${escapeHtml(member.name)} (${escapeHtml(member.rollNo)})</strong></div>
      <div class="desk-summary-row"><span>Package</span><strong>${escapeHtml(pkg.fullName)}</strong></div>
      <div class="desk-summary-row"><span>Credits Added</span><strong style="color:#0d8f58">+${pkg.credits} Credits</strong></div>
      <div class="desk-summary-row"><span>Current Wallet Balance</span><strong>${member.credits} Credits</strong></div>
      <div class="desk-summary-row"><span>New Balance After Confirm</span><strong style="color:#0d8f58">${member.credits + pkg.credits} Credits</strong></div>
    </div>
    <p style="margin:0;font-size:0.8rem;color:var(--text-muted)">
      Clicking "Confirm Demo Purchase" immediately updates your wallet balance and adds a demo purchase record to your transaction history.
    </p>
  `;

  document.getElementById('confirmBuyCreditsBtn').disabled = false;
  document.getElementById('buyCreditsModal').classList.remove('hidden');
}

function confirmBuyCredits() {
  const pkg = CREDIT_PACKAGES.find((p) => p.id === pendingBuyPackId);
  if (!pkg || !pendingPurchaseToken) return;

  const btn = document.getElementById('confirmBuyCreditsBtn');
  btn.disabled = true;

  const member = getActiveMember();
  const inserted = recordTransaction({
    memberId: member.id,
    title: `Purchased ${pkg.fullName} (Demo)`,
    type: 'purchase',
    packageName: pkg.fullName,
    amount: pkg.credits,
    mode: 'Demo Credit Purchase',
    dedupKey: pendingPurchaseToken,
  });

  if (!inserted) {
    showToast('Duplicate purchase prevented.', true);
    return;
  }

  member.credits += pkg.credits;
  pendingPurchaseToken = null;
  pendingBuyPackId = null;
  closeModalById('buyCreditsModal');
  saveState();
  renderAll();
  showToast(`Added +${pkg.credits} Credits (${pkg.name}) to ${member.firstName}'s wallet!`);
}

/* ==================== RENDERING: WALLET, SESSIONS & MENTOR DESK ==================== */
function renderUpcomingHomeCard() {
  const member = getActiveMember();
  const container = document.getElementById('homeUpcomingList');
  const upcoming = getMemberSessions(member.id)
    .filter((s) => s.status !== 'Completed' && s.status !== 'Cancelled')
    .slice(0, 3);

  if (upcoming.length === 0) {
    container.innerHTML = '<div class="empty-state" style="padding:14px">No upcoming sessions yet. Book or swap a skill!</div>';
    return;
  }

  container.innerHTML = upcoming
    .map((sess, idx) => {
      const statusCls = sess.status === 'Booked' ? 'status-booked' : 'status-upcoming';
      const counterparty = sess.learnerId === member.id ? sess.mentorName || sess.peerName : sess.learnerName || sess.peerName;
      return `
      <div class="upcoming-item" style="animation-delay:${idx * 65}ms" data-open-room="${escapeHtml(sess.id)}" title="Click to open live peer room">
        <div class="upcoming-mini-icon" style="background: linear-gradient(135deg, #2563eb, #0d9488)">
          ${getSkillIconMarkup(sess.iconType)}
        </div>
        <div class="upcoming-info">
          <strong>${escapeHtml(sess.title)}</strong>
          <span>with ${escapeHtml(counterparty)} · ${escapeHtml(sess.dateLabel)}</span>
        </div>
        <span class="status-pill ${statusCls}">${escapeHtml(sess.status)}</span>
      </div>
    `;
    })
    .join('');
}

function renderSessionsView() {
  const member = getActiveMember();
  const list = document.getElementById('sessionsList');
  const mySessions = getMemberSessions(member.id);

  const filtered = mySessions.filter((s) => {
    if (activeSessTab === 'completed') return s.status === 'Completed';
    if (activeSessTab === 'cancelled') return s.status === 'Cancelled';
    return s.status !== 'Completed' && s.status !== 'Cancelled';
  });

  if (filtered.length === 0) {
    list.innerHTML = `<div class="empty-state surface-card">No ${activeSessTab} sessions right now for ${escapeHtml(member.name)}.</div>`;
    return;
  }

  list.innerHTML = filtered
    .map((sess) => {
      const statusCls =
        sess.status === 'Completed'
          ? 'status-completed'
          : sess.status === 'Cancelled'
          ? 'status-cancelled'
          : sess.status === 'Booked'
          ? 'status-booked'
          : 'status-upcoming';

      const isMentor = sess.mentorId === member.id;
      const peerDisplay = isMentor ? sess.learnerName || sess.peerName : sess.mentorName || sess.peerName;
      const isCancelledOrDone = sess.status === 'Completed' || sess.status === 'Cancelled';

      return `
      <article class="session-card">
        <div class="request-head">
          <div class="peer-badge">
            <div class="peer-avatar">${escapeHtml(sess.peerInitials)}</div>
            <div>
              <strong>${escapeHtml(sess.title)}</strong>
              <div class="skill-mentor">${isMentor ? 'Teaching' : 'Learning from'} ${escapeHtml(peerDisplay)} · <span style="font-family:monospace">${escapeHtml(sess.bookingId || sess.id)}</span></div>
            </div>
          </div>
          <span class="status-pill ${statusCls}">${escapeHtml(sess.status)}</span>
        </div>

        <div style="font-size:0.8rem;color:var(--text-secondary);display:flex;gap:14px;flex-wrap:wrap">
          <span>📅 ${escapeHtml(sess.dateLabel)}</span>
          <span>🕒 ${sess.duration} min</span>
          <span>⇄ ${escapeHtml(sess.mode)}</span>
        </div>

        <p style="margin:0;font-size:0.82rem;color:var(--text-muted)">${escapeHtml(sess.notes)}</p>

        <div class="session-card-actions">
          <button class="btn-secondary-outline" data-open-room="${escapeHtml(sess.id)}">
            ${isCancelledOrDone ? 'View Notes & Chat' : '▶ Join Live Study Room'}
          </button>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${!isCancelledOrDone && !isMentor ? `<button class="btn-danger-outline" data-cancel-booking="${escapeHtml(sess.id)}">Cancel &amp; Refund</button>` : ''}
            ${!isCancelledOrDone ? `<button class="btn-primary-dark" data-quick-complete="${escapeHtml(sess.id)}">Complete Session</button>` : ''}
          </div>
        </div>
      </article>
    `;
    })
    .join('');
}

function renderWalletView() {
  const member = getActiveMember();
  const container = document.getElementById('transactionsList');
  const memberTxs = state.transactions.filter((tx) => tx.memberId === member.id);

  if (memberTxs.length === 0) {
    container.innerHTML = '<div class="empty-state">No credit transactions yet for this member.</div>';
    lastRenderedTxCount = 0;
    return;
  }

  const hasNewTx = lastRenderedTxCount !== null && memberTxs.length > lastRenderedTxCount;
  lastRenderedTxCount = memberTxs.length;

  container.innerHTML = memberTxs
    .map((tx, idx) => {
      const cls =
        tx.amount > 0 ? 'tx-earned' : tx.amount < 0 ? 'tx-spent' : 'tx-swap';
      const label =
        tx.amount > 0 ? `+${tx.amount} Credits` : tx.amount < 0 ? `${tx.amount} Credits` : '0 Credits (Swap)';
      const newCls = hasNewTx && idx === 0 ? ' tx-row-new' : '';
      return `
      <div class="tx-row${newCls}">
        <div>
          <strong style="font-size:0.88rem;display:block">${escapeHtml(tx.title)}</strong>
          <span style="font-size:0.75rem;color:var(--text-muted)">
            Type: <strong>${escapeHtml(tx.type.toUpperCase())}</strong> · Package/Ref: ${escapeHtml(tx.packageName || tx.mode)} · ${escapeHtml(tx.date)}
          </span>
        </div>
        <span class="tx-amount ${cls}">${label}</span>
      </div>
    `;
    })
    .join('');
}

function renderMentorDesk() {
  const member = getActiveMember();
  const incList = document.getElementById('incomingRequestsList');
  const pending = state.incomingRequests.filter(
    (r) => r.status === 'pending' && (!r.targetMentorId || r.targetMentorId === member.id)
  );

  if (pending.length === 0) {
    incList.innerHTML = '<div class="empty-state">No pending incoming learner requests right now.</div>';
  } else {
    incList.innerHTML = pending
      .map(
        (req) => `
      <div class="incoming-card">
        <div class="request-head">
          <div class="peer-badge">
            <div class="peer-avatar">${escapeHtml(req.initials)}</div>
            <div>
              <strong>${escapeHtml(req.learner)}</strong>
              <div class="skill-mentor">${escapeHtml(req.rollNo)} · Wants: <strong>${escapeHtml(req.wantsSkill)}</strong></div>
            </div>
          </div>
          <span class="swap-badge">${escapeHtml(req.mode)}</span>
        </div>
        <div style="font-size:0.78rem;color:var(--text-muted)">📅 Preferred: ${escapeHtml(req.preferredTime)}</div>
        <p style="margin:0;font-size:0.82rem;color:var(--text-secondary)">"${escapeHtml(req.message)}"</p>
        <div class="incoming-actions">
          <button class="btn-primary-dark" data-accept-incoming="${escapeHtml(req.id)}">✓ Accept &amp; Schedule</button>
          <button class="btn-secondary-outline" data-decline-incoming="${escapeHtml(req.id)}">Decline</button>
        </div>
      </div>
    `
      )
      .join('');
  }

  const offersList = document.getElementById('myOffersList');
  const myOffers = getMemberTeachingOffers(member);
  if (myOffers.length === 0) {
    offersList.innerHTML = '<div class="empty-state">You have not published any skill offers yet. Click "+ Add New Skill Offer" above!</div>';
  } else {
    offersList.innerHTML = myOffers
      .map((offer) => {
        recalcSkillOpenSlots(offer);
        return `
      <div class="my-offer-card">
        <div class="request-head">
          <strong>${escapeHtml(offer.title)}</strong>
          <span class="level-pill ${getLevelClass(offer.level)}">${escapeHtml(offer.level)}</span>
        </div>
        <div style="font-size:0.78rem;color:var(--text-secondary)">
          ${escapeHtml(offer.category)} · ${offer.duration} min · ${offer.credits} Credits · ${offer.slots} open slots
        </div>
        <div class="skill-swap-wants">⇄ Swap Wants: ${escapeHtml((offer.swapWants || []).join(', ') || 'Any skill')}</div>
        <p style="margin:0;font-size:0.8rem;color:var(--text-muted)">${escapeHtml(offer.description)}</p>
      </div>
    `;
      })
      .join('');
  }
}

function renderNotifications() {
  const list = document.getElementById('notifList');
  list.innerHTML = state.notifications
    .map(
      (n) => `
    <button class="notif-item ${n.unread ? 'unread' : ''}" data-notif-view="${escapeHtml(n.actionView)}">
      <strong>${escapeHtml(n.title)}</strong>
      <span>${escapeHtml(n.body)}</span>
      <time>${escapeHtml(n.time)}</time>
    </button>
  `
    )
    .join('');
}

function renderAll() {
  renderHeaderAndSidebarStats();
  renderMarketplaceGrids();
  renderPeerRequests();
  renderBookingDesk();
  renderBuyCreditsView();
  renderUpcomingHomeCard();
  renderSessionsView();
  renderWalletView();
  renderMentorDesk();
  renderNotifications();
}

/* ==================== MARKETPLACE BOOK / SWAP MODAL ==================== */
function openBookingModal(skillId) {
  const member = getActiveMember();
  const skill = state.skills.find((s) => s.id === skillId);
  if (!skill) return;
  if (skill.mentorId === member.id || skill.mentorRoll === member.rollNo) {
    showToast('You cannot book your own skill offer.', true);
    return;
  }
  recalcSkillOpenSlots(skill);
  if (skill.slots <= 0) {
    showToast('This skill offer currently has no open future slots.', true);
    return;
  }

  activeBookingSkillId = skillId;
  document.getElementById('bookingSkillCategory').textContent = `${skill.category} · ${skill.level}`;
  document.getElementById('bookingModalTitle').textContent = `Learn ${skill.title}`;
  document.getElementById('modalCreditCostLabel').textContent = `Pay ${skill.credits} ${skill.credits === 1 ? 'credit' : 'credits'}`;

  document.getElementById('bookingMentorSummary').innerHTML = `
    <div>
      <strong>Mentor: ${escapeHtml(skill.mentor)}</strong>
      <div style="font-size:0.76rem;color:var(--text-muted)">${escapeHtml(skill.description)}</div>
    </div>
    <span class="swap-badge">★ ${skill.rating.toFixed(1)}</span>
  `;

  const myOffers = getMemberTeachingOffers(member);
  const swapSelect = document.getElementById('swapSkillSelect');
  swapSelect.innerHTML = myOffers.length
    ? myOffers.map((o) => `<option value="${escapeHtml(o.title)}">${escapeHtml(o.title)} (${o.duration} min)</option>`).join('')
    : '<option value="Peer Help Session">Peer Help Session (30 min)</option>';

  const slotSelect = document.getElementById('sessionSlotSelect');
  slotSelect.innerHTML = (skill.timeSlots || [])
    .map((sl) => {
      const past = isSlotPast(sl);
      const tag = past ? ' (Past)' : sl.occupied ? ' (Occupied)' : '';
      return `<option value="${escapeHtml(sl.id)}">${escapeHtml(formatSlotLabel(sl.date, sl.time))}${tag}</option>`;
    })
    .join('');

  const matchHint = document.getElementById('swapMatchHint');
  if (doesMentorMatchUserOffers(skill)) {
    matchHint.textContent = `Great match! ${skill.mentor} wants to learn: ${skill.swapWants.join(', ')}.`;
  } else {
    matchHint.textContent = `${skill.mentor} usually swaps for: ${(skill.swapWants || []).join(', ') || 'peer skills'}.`;
  }

  document.querySelector('input[name="bookingMode"][value="credits"]').checked = true;
  document.getElementById('swapSkillPickerWrap').classList.add('hidden');
  document.getElementById('bookingNoteInput').value = '';
  document.getElementById('bookingModal').classList.remove('hidden');
}

function handleModalBookingSubmit(e) {
  e.preventDefault();
  const mode = document.querySelector('input[name="bookingMode"]:checked').value;
  const slotId = document.getElementById('sessionSlotSelect').value;
  const offeredSkill = document.getElementById('swapSkillSelect').value;
  const note = document.getElementById('bookingNoteInput').value.trim();

  const res = validateAndCreateBooking({
    skillId: activeBookingSkillId,
    slotId,
    mode,
    offeredSkill,
    note,
  });

  if (!res.ok) {
    showToast(res.error, true);
    return;
  }

  closeModalById('bookingModal');
  showToast(`Booked ${res.session.title} (${res.session.bookingId})!`);
}

/* ==================== CANCELLATION, REFUND & COMPLETION ==================== */
function cancelSessionBooking(sessionId) {
  const sess = state.sessions.find((s) => s.id === sessionId);
  if (!sess || sess.status === 'Completed' || sess.status === 'Cancelled') return;

  const learner = getMemberById(sess.learnerId) || getActiveMember();
  sess.status = 'Cancelled';

  // Free slot if linked
  const skill = state.skills.find((s) => s.id === sess.skillId);
  if (skill && Array.isArray(skill.timeSlots)) {
    const slot = skill.timeSlots.find((sl) => sl.id === sess.slotId);
    if (slot) slot.occupied = false;
    recalcSkillOpenSlots(skill);
  }

  if (sess.creditsCost > 0 && !sess.refunded) {
    const refundKey = `refund-${sess.bookingId || sess.id}`;
    const inserted = recordTransaction({
      memberId: learner.id,
      title: `Refund for cancelled ${sess.title} (${sess.bookingId || sess.id})`,
      type: 'refund',
      packageName: sess.bookingId || sess.id,
      amount: sess.creditsCost,
      mode: 'Booking Refund',
      dedupKey: refundKey,
    });
    if (inserted) {
      learner.credits += sess.creditsCost;
      sess.refunded = true;
    }
    showToast(`Session cancelled. +${sess.creditsCost} Credits refunded to ${learner.firstName}'s wallet.`);
  } else {
    showToast(`Session ${sess.bookingId || ''} cancelled.`);
  }

  saveState();
  renderAll();
}

function completeActiveSession(sessionId) {
  const sess = state.sessions.find((s) => s.id === sessionId);
  if (!sess || sess.status === 'Completed' || sess.status === 'Cancelled') return;

  sess.status = 'Completed';

  const learner = getMemberById(sess.learnerId);
  if (learner) learner.hoursLearned += 1;

  const mentor = getMemberById(sess.mentorId);
  if (mentor) mentor.hoursTaught += 1;

  // Settle mentor credit earning once (preventing duplicate payouts)
  if (sess.creditsCost > 0 && !sess.payoutSettled && mentor) {
    const payoutKey = `earning-${sess.bookingId || sess.id}`;
    const inserted = recordTransaction({
      memberId: mentor.id,
      title: `Completed mentoring: ${sess.title} (${sess.bookingId || sess.id})`,
      type: 'earning',
      packageName: sess.bookingId || sess.id,
      amount: sess.creditsCost,
      mode: 'Mentoring Payout',
      dedupKey: payoutKey,
    });
    if (inserted) {
      mentor.credits += sess.creditsCost;
      sess.payoutSettled = true;
    }
  }

  saveState();
  renderAll();
  showToast(`Session "${sess.title}" completed with ${selectedRating}★ rating!`);
}

/* ==================== CREATE SKILL OFFER / LEARN REQUEST ==================== */
function openCreateModal(type) {
  document.getElementById('createTypeInput').value = type;
  const isOffer = type === 'offer';
  document.getElementById('createModalEyebrow').textContent = isOffer ? 'Share Your Expertise' : 'Ask the Community';
  document.getElementById('createModalTitle').textContent = isOffer ? 'Offer a Skill to Peers' : 'Post What You Want to Learn';
  document.getElementById('createTitleLabel').textContent = isOffer ? 'Skill You Can Teach' : 'Skill You Want to Learn';
  document.getElementById('createCreditsLabel').textContent = isOffer ? 'Credits Per Session' : 'Credits Reward (or Swap)';
  document.getElementById('createSwapLabel').textContent = isOffer
    ? 'Skill You Want to Learn in Return (for 1-on-1 Swap)'
    : 'Skill You Can Teach in Return';
  document.getElementById('createSubmitBtn').textContent = isOffer ? 'Publish Offer →' : 'Post Request →';
  document.getElementById('createForm').reset();
  document.getElementById('createModal').classList.remove('hidden');
}

function handleCreateSubmit(e) {
  e.preventDefault();
  const member = getActiveMember();
  const type = document.getElementById('createTypeInput').value;
  const title = document.getElementById('createTitleInput').value.trim();
  const category = document.getElementById('createCategoryInput').value;
  const level = document.getElementById('createLevelInput').value;
  const duration = Number(document.getElementById('createDurationInput').value);
  const credits = Number(document.getElementById('createCreditsInput').value);
  const swapInput = document.getElementById('createSwapWantInput').value.trim();
  const desc = document.getElementById('createDescInput').value.trim();

  if (!title) return;

  if (type === 'offer') {
    const tomorrow = getRelativeDateStr(1);
    const day2 = getRelativeDateStr(2);
    const newSkill = {
      id: `skill-${Date.now()}`,
      title,
      mentorId: member.id,
      mentor: member.name,
      mentorRoll: member.rollNo,
      mentorInitials: member.initials,
      category,
      level,
      rating: 5.0,
      reviews: 1,
      duration,
      credits,
      slots: 2,
      maxSlots: 2,
      iconType: 'code',
      iconBg: 'linear-gradient(135deg, #0d9488, #0284c7)',
      cardTint: 'linear-gradient(135deg, rgba(209, 250, 229, 0.55), rgba(240, 253, 250, 0.85))',
      swapWants: swapInput ? swapInput.split(',').map((s) => s.trim()).filter(Boolean) : ['UI/UX Design'],
      description: desc,
      timeSlots: [
        { id: `slot-${Date.now()}-1`, date: tomorrow, time: '17:30', occupied: false },
        { id: `slot-${Date.now()}-2`, date: day2, time: '19:00', occupied: false },
      ],
    };
    state.skills.push(newSkill);
    showToast(`Published "${title}" to Marketplace, Booking Desk & Mentor Desk!`);
  } else {
    state.peerRequests.unshift({
      id: `req-${Date.now()}`,
      student: member.name,
      rollNo: member.rollNo,
      initials: member.initials,
      wantsToLearn: title,
      canTeachInReturn: swapInput || 'C++ & DSA',
      level,
      duration,
      rewardCredits: credits,
      note: desc,
      postedAgo: 'Just now',
    });
    showToast(`Posted learning request for "${title}"!`);
  }

  closeModalById('createModal');
  saveState();
  renderAll();
}

/* ==================== LIVE PEER LEARNING ROOM ==================== */
function openLiveRoom(sessionId) {
  const sess = state.sessions.find((s) => s.id === sessionId);
  if (!sess) return;

  activeRoomSessionId = sessionId;
  document.getElementById('roomMetaBadge').textContent = `${sess.bookingId || ''} · ${sess.mode} · ${sess.dateLabel}`;
  document.getElementById('roomTitle').textContent = `${sess.title} with ${sess.peerName}`;
  document.getElementById('roomSharedNotes').value = sess.notes || '';

  const completeBtn = document.getElementById('completeSessionBtn');
  const isClosed = sess.status === 'Completed' || sess.status === 'Cancelled';
  completeBtn.disabled = isClosed;
  completeBtn.textContent = sess.status === 'Completed' ? '✓ Completed' : sess.status === 'Cancelled' ? 'Cancelled' : '✓ Complete Session';

  renderRoomChat(sess);
  startRoomTimer();
  document.getElementById('roomModal').classList.remove('hidden');
}

function renderRoomChat(sess) {
  const member = getActiveMember();
  const box = document.getElementById('roomChatMessages');
  box.innerHTML = (sess.chat || [])
    .map((msg) => {
      const isSelf = msg.sender === 'You' || msg.sender === member.name;
      return `
      <div class="chat-msg ${isSelf ? 'self' : 'peer'}">
        <div>${escapeHtml(msg.text)}</div>
        <small>${escapeHtml(msg.sender)} · ${escapeHtml(msg.time)}</small>
      </div>
    `;
    })
    .join('');
  box.scrollTop = box.scrollHeight;
}

function startRoomTimer() {
  clearInterval(roomTimerInterval);
  roomSeconds = 0;
  const timerEl = document.getElementById('roomTimer');
  timerEl.textContent = '⏱ 00:00';
  roomTimerInterval = setInterval(() => {
    roomSeconds += 1;
    const mins = String(Math.floor(roomSeconds / 60)).padStart(2, '0');
    const secs = String(roomSeconds % 60).padStart(2, '0');
    timerEl.textContent = `⏱ ${mins}:${secs}`;
  }, 1000);
}

function closeModalById(id) {
  const modal = document.getElementById(id);
  if (!modal || modal.classList.contains('hidden')) return;
  if (id === 'roomModal') clearInterval(roomTimerInterval);

  if (prefersReducedMotion()) {
    modal.classList.add('hidden');
    return;
  }
  modal.classList.add('is-closing');
  setTimeout(() => {
    modal.classList.remove('is-closing');
    modal.classList.add('hidden');
  }, 175);
}

/* ==================== PEER REQUEST & MENTOR DESK ACTIONS ==================== */
function acceptPeerLearnRequest(reqId) {
  const member = getActiveMember();
  const idx = state.peerRequests.findIndex((r) => r.id === reqId);
  if (idx === -1) return;
  const req = state.peerRequests[idx];
  const tomorrow = getRelativeDateStr(1);

  const inserted = recordTransaction({
    memberId: member.id,
    title: `Scheduled to teach ${req.wantsToLearn} to ${req.student}`,
    type: 'earning',
    packageName: `REQ-${req.id}`,
    amount: req.rewardCredits,
    mode: 'Peer Request Accepted',
    dedupKey: `peer-req-${req.id}`,
  });

  if (inserted) {
    member.credits += req.rewardCredits;
  }

  state.sessions.unshift({
    id: `sess-${Date.now()}`,
    bookingId: generateUniqueBookingId(),
    skillId: null,
    slotId: null,
    learnerId: req.rollNo,
    learnerName: req.student,
    mentorId: member.id,
    mentorName: member.name,
    title: req.wantsToLearn,
    peerName: req.student,
    peerInitials: req.initials,
    role: 'teaching',
    mode: `Swap / +${req.rewardCredits} Cr`,
    creditsCost: 0,
    date: tomorrow,
    time: '18:00',
    dateLabel: formatSlotLabel(tomorrow, '18:00'),
    duration: req.duration,
    status: 'Booked',
    refunded: false,
    payoutSettled: true,
    iconType: 'code',
    notes: `Teaching ${req.wantsToLearn}. Peer offered ${req.canTeachInReturn} in return!`,
    chat: [
      { sender: req.student, text: `Thank you ${member.firstName}! Looking forward to learning ${req.wantsToLearn}!`, time: 'Just now' },
    ],
  });

  state.peerRequests.splice(idx, 1);
  saveState();
  renderAll();
  showToast(`Accepted ${req.student}'s request! +${req.rewardCredits} Credits earned.`);
}

function handleIncomingRequest(reqId, accept) {
  const member = getActiveMember();
  const idx = state.incomingRequests.findIndex((r) => r.id === reqId);
  if (idx === -1) return;
  const req = state.incomingRequests[idx];
  req.status = accept ? 'accepted' : 'declined';

  if (accept) {
    const earned = req.mode.includes('Credit') ? 3 : 0;
    if (earned > 0) {
      const inserted = recordTransaction({
        memberId: member.id,
        title: `Accepted ${req.wantsSkill} session with ${req.learner}`,
        type: 'earning',
        packageName: `INC-${req.id}`,
        amount: earned,
        mode: 'Mentoring Credit Earned',
        dedupKey: `incoming-${req.id}`,
      });
      if (inserted) member.credits += earned;
    }
    const tomorrow = getRelativeDateStr(1);
    state.sessions.unshift({
      id: `sess-${Date.now()}`,
      bookingId: generateUniqueBookingId(),
      skillId: null,
      slotId: null,
      learnerId: req.rollNo,
      learnerName: req.learner,
      mentorId: member.id,
      mentorName: member.name,
      title: req.wantsSkill,
      peerName: req.learner,
      peerInitials: req.initials,
      role: 'teaching',
      mode: req.mode,
      creditsCost: 0,
      date: tomorrow,
      time: '18:30',
      dateLabel: req.preferredTime,
      duration: 60,
      status: 'Booked',
      refunded: false,
      payoutSettled: true,
      iconType: 'code',
      notes: req.message,
      chat: [{ sender: req.learner, text: req.message, time: 'Earlier' }],
    });
    showToast(`Scheduled with ${req.learner}! ${earned ? `+${earned} Credits earned.` : 'Swap confirmed!'}`);
  } else {
    showToast(`Declined request from ${req.learner}.`);
  }

  saveState();
  renderAll();
}

/* ==================== EVENT WIRING ==================== */
function bindEvents() {
  document.addEventListener('click', (e) => {
    const navTrigger = e.target.closest('[data-nav]');
    if (navTrigger) {
      e.preventDefault();
      switchView(navTrigger.dataset.nav);
      return;
    }

    const bookBtn = e.target.closest('[data-book-skill]');
    if (bookBtn && !bookBtn.disabled) {
      openBookingModal(bookBtn.dataset.bookSkill);
      return;
    }

    const selectDeskBtn = e.target.closest('[data-select-desk-skill]');
    if (selectDeskBtn) {
      deskSelectedSkillId = selectDeskBtn.dataset.selectDeskSkill;
      document.getElementById('deskAlertBox').classList.add('hidden');
      renderBookingDesk();
      return;
    }

    const buyPackBtn = e.target.closest('[data-buy-pack]');
    if (buyPackBtn) {
      openBuyCreditsModal(buyPackBtn.dataset.buyPack);
      return;
    }

    const cancelBookingBtn = e.target.closest('[data-cancel-booking]');
    if (cancelBookingBtn) {
      cancelSessionBooking(cancelBookingBtn.dataset.cancelBooking);
      return;
    }

    const roomTrigger = e.target.closest('[data-open-room]');
    if (roomTrigger) {
      openLiveRoom(roomTrigger.dataset.openRoom);
      return;
    }

    const quickComplete = e.target.closest('[data-quick-complete]');
    if (quickComplete) {
      completeActiveSession(quickComplete.dataset.quickComplete);
      return;
    }

    const peerReqBtn = e.target.closest('[data-accept-peer-req]');
    if (peerReqBtn) {
      acceptPeerLearnRequest(peerReqBtn.dataset.acceptPeerReq);
      return;
    }

    const incAccept = e.target.closest('[data-accept-incoming]');
    if (incAccept) {
      handleIncomingRequest(incAccept.dataset.acceptIncoming, true);
      return;
    }

    const incDecline = e.target.closest('[data-decline-incoming]');
    if (incDecline) {
      handleIncomingRequest(incDecline.dataset.declineIncoming, false);
      return;
    }

    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      closeModalById(closeBtn.dataset.closeModal);
      return;
    }

    const notifItem = e.target.closest('[data-notif-view]');
    if (notifItem) {
      document.getElementById('notifPopover').classList.add('hidden');
      switchView(notifItem.dataset.notifView);
      return;
    }

    if (!e.target.closest('.popover-anchor')) {
      document.getElementById('notifPopover').classList.add('hidden');
      document.getElementById('userPopover').classList.add('hidden');
    }
  });

  // Mobile sidebar
  document.getElementById('mobileMenuBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebarBackdrop').classList.add('open');
  });
  document.getElementById('sidebarBackdrop').addEventListener('click', closeMobileSidebar);

  // Theme toggle
  document.getElementById('themeToggleBtn').addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  });

  // Demo member switcher
  document.getElementById('demoMemberSelect').addEventListener('change', (e) => {
    state.activeMemberId = e.target.value;
    document.getElementById('deskAlertBox').classList.add('hidden');
    document.getElementById('deskConfirmCard').classList.add('hidden');
    document.getElementById('userPopover').classList.add('hidden');
    const member = getActiveMember();
    saveState();
    renderAll();
    showToast(`Switched demo member to ${member.name} (${member.rollNo}) · ${member.credits} Credits`);
  });

  // Popovers
  document.getElementById('notifBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('userPopover').classList.add('hidden');
    document.getElementById('notifPopover').classList.toggle('hidden');
  });

  document.getElementById('userMenuBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('notifPopover').classList.add('hidden');
    document.getElementById('userPopover').classList.toggle('hidden');
  });

  document.getElementById('markReadBtn').addEventListener('click', () => {
    state.notifications.forEach((n) => (n.unread = false));
    saveState();
    renderHeaderAndSidebarStats();
    renderNotifications();
  });

  document.getElementById('resetDemoBtn').addEventListener('click', () => {
    state = createDefaultState();
    saveState();
    applyTheme(state.theme);
    switchView('home');
    showToast('Demo data restored.');
  });

  // Home / Marketplace filters & search
  ['categoryFilter', 'levelFilter', 'sortFilter'].forEach((id) => {
    document.getElementById(id).addEventListener('change', renderMarketplaceGrids);
  });

  document.getElementById('homeSearchInput').addEventListener('input', (e) => {
    document.getElementById('globalSearchInput').value = e.target.value;
    renderMarketplaceGrids();
  });

  document.getElementById('globalSearchInput').addEventListener('input', (e) => {
    document.getElementById('homeSearchInput').value = e.target.value;
    renderMarketplaceGrids();
  });

  document.getElementById('swapMatchChip').addEventListener('click', (e) => {
    onlySwapMatches = !onlySwapMatches;
    e.currentTarget.classList.toggle('active', onlySwapMatches);
    renderMarketplaceGrids();
  });

  // Booking Desk filters & selectors
  ['deskCategoryFilter', 'deskLevelFilter'].forEach((id) => {
    document.getElementById(id).addEventListener('change', renderBookingDesk);
  });
  document.getElementById('deskSearchInput').addEventListener('input', renderBookingDesk);

  document.getElementById('deskSkillSelect').addEventListener('change', (e) => {
    const firstMatch = state.skills.find((s) => s.title === e.target.value);
    if (firstMatch) deskSelectedSkillId = firstMatch.id;
    document.getElementById('deskAlertBox').classList.add('hidden');
    renderBookingDesk();
  });

  document.getElementById('deskMentorSelect').addEventListener('change', (e) => {
    deskSelectedSkillId = e.target.value;
    document.getElementById('deskAlertBox').classList.add('hidden');
    renderBookingDesk();
  });

  document.getElementById('deskBookingForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const alertBox = document.getElementById('deskAlertBox');
    const confirmCard = document.getElementById('deskConfirmCard');
    alertBox.classList.add('hidden');
    confirmCard.classList.add('hidden');

    const skillId = document.getElementById('deskMentorSelect').value || deskSelectedSkillId;
    const slotId = document.getElementById('deskSlotSelect').value;
    const note = document.getElementById('deskNotesInput').value.trim();

    const res = validateAndCreateBooking({
      skillId,
      slotId,
      mode: 'credits',
      note,
    });

    if (!res.ok) {
      alertBox.textContent = res.error;
      alertBox.classList.remove('hidden');
      showToast(res.error, true);
      return;
    }

    document.getElementById('deskNotesInput').value = '';
    confirmCard.innerHTML = `
      <span class="booking-id-badge">Booking ID: ${escapeHtml(res.session.bookingId)}</span>
      <strong>Session Confirmed!</strong>
      <span>${escapeHtml(res.session.title)} with ${escapeHtml(res.session.mentorName)} on ${escapeHtml(res.session.dateLabel)}. Deducted ${res.session.creditsCost} Credits.</span>
      <button type="button" class="btn-primary-dark" style="align-self:flex-start;margin-top:4px;" data-nav="sessions">View in My Sessions →</button>
    `;
    confirmCard.classList.remove('hidden');
    showToast(`Booked! ID: ${res.session.bookingId}`);
  });

  // Buy Credits Confirm
  document.getElementById('confirmBuyCreditsBtn').addEventListener('click', confirmBuyCredits);

  // Hero & CTAs
  const heroSwapBtn = document.getElementById('heroSwapBtn');
  if (heroSwapBtn) {
    heroSwapBtn.addEventListener('click', () => {
      switchView('marketplace');
      document.querySelector('[data-mkt-tab="requests"]').click();
    });
  }

  document.getElementById('openOfferSkillBtn').addEventListener('click', () => openCreateModal('offer'));
  document.getElementById('mktOfferSkillBtn').addEventListener('click', () => openCreateModal('offer'));
  document.getElementById('mentorAddOfferBtn').addEventListener('click', () => openCreateModal('offer'));
  document.getElementById('sidebarPromoBtn').addEventListener('click', () => openCreateModal('offer'));
  document.getElementById('levelUpStartBtn').addEventListener('click', () => openCreateModal('offer'));
  document.getElementById('postLearnReqBtn').addEventListener('click', () => openCreateModal('request'));

  // Marketplace tabs
  document.querySelectorAll('[data-mkt-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('[data-mkt-tab]').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      const target = tab.dataset.mktTab;
      document.getElementById('mktOffersTab').classList.toggle('active', target === 'offers');
      document.getElementById('mktRequestsTab').classList.toggle('active', target === 'requests');
    });
  });

  // Session tabs
  document.querySelectorAll('[data-sess-tab]').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('[data-sess-tab]').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      activeSessTab = tab.dataset.sessTab;
      renderSessionsView();
    });
  });

  // Modal Booking mode switch
  document.querySelectorAll('input[name="bookingMode"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      document.getElementById('swapSkillPickerWrap').classList.toggle('hidden', e.target.value !== 'swap');
    });
  });

  document.getElementById('bookingForm').addEventListener('submit', handleModalBookingSubmit);
  document.getElementById('createForm').addEventListener('submit', handleCreateSubmit);

  // Room notes, chat & completion
  document.getElementById('roomSharedNotes').addEventListener('input', (e) => {
    const sess = state.sessions.find((s) => s.id === activeRoomSessionId);
    if (sess) {
      sess.notes = e.target.value;
      saveState();
    }
  });

  document.getElementById('roomChatForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('roomChatInput');
    const text = input.value.trim();
    if (!text) return;

    const sess = state.sessions.find((s) => s.id === activeRoomSessionId);
    if (!sess) return;

    sess.chat = sess.chat || [];
    sess.chat.push({ sender: 'You', text, time: 'Now' });
    input.value = '';
    saveState();
    renderRoomChat(sess);

    setTimeout(() => {
      if (activeRoomSessionId !== sess.id) return;
      sess.chat.push({
        sender: sess.peerName,
        text: `Got it! Let's walk through "${text.slice(0, 45)}" step by step on the shared pad.`,
        time: 'Just now',
      });
      saveState();
      renderRoomChat(sess);
    }, 750);
  });

  document.querySelectorAll('#roomRatingStars .star-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedRating = Number(btn.dataset.star);
      document.querySelectorAll('#roomRatingStars .star-btn').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.star) <= selectedRating);
      });
    });
  });

  document.getElementById('completeSessionBtn').addEventListener('click', () => {
    if (!activeRoomSessionId) return;
    completeActiveSession(activeRoomSessionId);
    closeModalById('roomModal');
  });

  bindCarouselEvents();
}

/* ==================== CAROUSEL, REVEALS, COUNT-UP & CURSOR ==================== */
function bindCarouselEvents() {
  const wrap = document.getElementById('marketplaceCarouselWrap');
  const viewport = document.getElementById('marketplaceCarouselViewport');
  const prevBtn = document.getElementById('carouselPrevBtn');
  const nextBtn = document.getElementById('carouselNextBtn');
  const dotsWrap = document.getElementById('carouselDots');

  if (prevBtn) {
    prevBtn.addEventListener('click', () => {
      goToCarouselPage(carouselPage - 1);
      startCarouselAutoPlay();
    });
  }

  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      goToCarouselPage(carouselPage + 1);
      startCarouselAutoPlay();
    });
  }

  if (dotsWrap) {
    dotsWrap.addEventListener('click', (e) => {
      const dot = e.target.closest('[data-carousel-dot]');
      if (!dot) return;
      goToCarouselPage(Number(dot.dataset.carouselDot));
      startCarouselAutoPlay();
    });
  }

  if (wrap) {
    wrap.addEventListener('mouseenter', () => { carouselPaused = true; });
    wrap.addEventListener('mouseleave', () => { carouselPaused = false; });
    wrap.addEventListener('focusin', () => { carouselPaused = true; });
    wrap.addEventListener('focusout', () => { carouselPaused = false; });
    wrap.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToCarouselPage(carouselPage - 1);
        startCarouselAutoPlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToCarouselPage(carouselPage + 1);
        startCarouselAutoPlay();
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-backdrop:not(.hidden)').forEach((m) => closeModalById(m.id));
    }
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModalById(backdrop.id);
    });
  });

  if (viewport) {
    let touchStartX = 0;
    viewport.addEventListener('touchstart', (e) => {
      if (e.touches && e.touches.length) touchStartX = e.touches[0].clientX;
      carouselPaused = true;
    }, { passive: true });

    viewport.addEventListener('touchend', (e) => {
      if (e.changedTouches && e.changedTouches.length) {
        const dx = e.changedTouches[0].clientX - touchStartX;
        if (Math.abs(dx) > 40) {
          goToCarouselPage(dx < 0 ? carouselPage + 1 : carouselPage - 1);
        }
      }
      carouselPaused = false;
    }, { passive: true });
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => {
      updateCarouselUI();
    });
  }

  startCarouselAutoPlay();
}

function animateStatsStrip() {
  if (statsAnimatedOnce || prefersReducedMotion()) return;
  statsAnimatedOnce = true;

  document.querySelectorAll('#statsStrip [data-stat-target]').forEach((el) => {
    const target = Number(el.dataset.statTarget);
    const decimals = Number(el.dataset.statDecimals || 0);
    const suffix = el.dataset.statSuffix || '';
    const useComma = el.dataset.statFormat === 'comma';
    const duration = 680;
    const start = performance.now();

    function step(now) {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const val = target * eased;
      let formatted = decimals > 0 ? val.toFixed(decimals) : String(Math.round(val));
      if (useComma && decimals === 0) {
        formatted = Math.round(val).toLocaleString('en-US');
      }
      el.textContent = `${formatted}${suffix}`;
      if (progress < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
}

function initScrollReveals() {
  const revealEls = document.querySelectorAll('.reveal-on-scroll');
  if (prefersReducedMotion() || typeof IntersectionObserver === 'undefined') {
    revealEls.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          if (entry.target.id === 'statsStrip') {
            animateStatsStrip();
          }
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12 }
  );

  revealEls.forEach((el) => observer.observe(el));
}

function initCustomCursorAndMagnetics() {
  if (typeof window === 'undefined' || prefersReducedMotion()) return;
  if (!window.matchMedia || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

  const glow = document.getElementById('cursorGlow');
  const ring = document.getElementById('cursorRing');
  const dot = document.getElementById('cursorDot');
  if (!glow || !ring || !dot) return;

  let mouseX = -200;
  let mouseY = -200;
  let ringX = -200;
  let ringY = -200;
  let rafId = null;
  let disabledByTouch = false;

  function renderCursorFrame() {
    if (disabledByTouch) return;
    ringX += (mouseX - ringX) * 0.22;
    ringY += (mouseY - ringY) * 0.22;
    glow.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0)`;
    dot.style.transform = `translate3d(${mouseX}px, ${mouseY}px, 0)`;
    ring.style.transform = `translate3d(${ringX}px, ${ringY}px, 0)`;
    rafId = requestAnimationFrame(renderCursorFrame);
  }

  document.addEventListener('touchstart', () => {
    disabledByTouch = true;
    glow.classList.remove('is-visible');
    ring.classList.remove('is-visible');
    dot.classList.remove('is-visible');
  }, { passive: true, once: true });

  document.addEventListener('mousemove', (e) => {
    if (disabledByTouch) return;
    mouseX = e.clientX;
    mouseY = e.clientY;
    glow.classList.add('is-visible');
    ring.classList.add('is-visible');
    dot.classList.add('is-visible');

    const isTextInput = Boolean(e.target.closest('input:not([type="button"]):not([type="submit"]), textarea, [contenteditable]'));
    ring.classList.toggle('is-text', isTextInput);
    dot.classList.toggle('is-text', isTextInput);

    const interactive = !isTextInput && Boolean(
      e.target.closest('a, button, select, .skill-card, .upcoming-item, .desk-offer-card, .package-card, .stat-card')
    );
    ring.classList.toggle('is-interactive', interactive);
    dot.classList.toggle('is-interactive', interactive);

    if (!rafId) {
      rafId = requestAnimationFrame(renderCursorFrame);
    }
  }, { passive: true });

  document.addEventListener('mousedown', (e) => {
    if (disabledByTouch) return;
    const isTextInput = Boolean(e.target.closest('input, textarea, [contenteditable]'));
    if (isTextInput) return;
    const ripple = document.createElement('span');
    ripple.className = 'cursor-ripple';
    ripple.style.setProperty('--rx', `${e.clientX}px`);
    ripple.style.setProperty('--ry', `${e.clientY}px`);
    document.body.appendChild(ripple);
    setTimeout(() => ripple.remove(), 500);
  }, { passive: true });

  document.addEventListener('mouseleave', () => {
    glow.classList.remove('is-visible');
    ring.classList.remove('is-visible');
    dot.classList.remove('is-visible');
  });

  // Gentle magnetic hover on primary CTA buttons (max ±4px)
  const magneticSelector = '.btn-primary-dark, .btn-teach-pill, .btn-white-pill';
  let activeMagnet = null;

  document.addEventListener('mousemove', (e) => {
    if (disabledByTouch) return;
    const btn = e.target.closest(magneticSelector);
    if (activeMagnet && activeMagnet !== btn) {
      activeMagnet.style.transform = '';
      activeMagnet = null;
    }
    if (!btn || btn.disabled) return;
    activeMagnet = btn;
    const rect = btn.getBoundingClientRect();
    const dx = ((e.clientX - rect.left) / rect.width - 0.5) * 7;
    const dy = ((e.clientY - rect.top) / rect.height - 0.5) * 5;
    btn.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  }, { passive: true });

  document.addEventListener('mouseout', (e) => {
    const btn = e.target.closest(magneticSelector);
    if (btn && !btn.contains(e.relatedTarget)) {
      btn.style.transform = '';
      if (activeMagnet === btn) activeMagnet = null;
    }
  });
}

/* ==================== BOOT ==================== */
document.addEventListener('DOMContentLoaded', () => {
  applyTheme(state.theme || 'light');
  bindEvents();
  const validViews = ['home', 'marketplace', 'book-session', 'wallet', 'buy-credits', 'sessions', 'mentor'];
  const hashView = window.location.hash.replace('#', '');
  const initialView = validViews.includes(hashView) ? hashView : (validViews.includes(state.activeView) ? state.activeView : 'home');

  const homeGrid = document.getElementById('homeSkillsGrid');
  if (initialView === 'home' && showBriefSkeletonIfNeeded(homeGrid, 3)) {
    renderHeaderAndSidebarStats();
    renderUpcomingHomeCard();
    setTimeout(() => {
      switchView(initialView);
      initScrollReveals();
    }, 180);
  } else {
    switchView(initialView);
    initScrollReveals();
  }

  initCustomCursorAndMagnetics();
});
