import { configureUltrasound, allocateUltrasoundReports, roomRosterEntries, supervisionPairs, supervisionLayoutValid, displayReportName, reportRosterEntryText } from "./ultrasound-supervision.js?v=6";
const columns = [
  ["xray-report", "X线报告"], ["xray-teaching", "X线带教"],
  ["xray-shooting", "X线拍摄"],
  ["xray-report-east", "X线报告（东区）"], ["xray-shooting-east", "X线拍摄（东区）"],
  ["ct-review", "CT/MRI审核"], ["ct-report", "CT/MRI报告"], ["ct-report-east", "CT/MRI报告（东区）"],
  ["ct-scan-teaching", "客服/带教"],
  ["ct-scan", "CT/MRI扫查"], ["ct-scan-east", "CT/MRI扫查（东区）"],
  ["us-room-1", "超声1号屋"], ["us-room-1-east", "超声1号屋（东区）"],
  ["us-room-2", "超声2号屋"], ["us-room-2-east", "超声2号屋（东区）"], ["us-room-3", "超声3号屋"],
  ["us-room-4", "超声4号屋"], ["us-echo-east", "心超屋（东区）"],
  ["us-report", "超声报告"],
  ["us-coordination-teaching", "超声统筹带教"], ["us-coordination-east", "超声统筹（东区）"],
  ["us-new-coordination", "超声新人统筹"], ["night", "夜班"], ["night-east", "夜班（东区）"],
  ["outpatient", "门诊/跟诊"], ["outpatient-night", "门诊夜班"], ["management", "管理"], ["annual-leave", "年假"], ["expansion", "拓展"],
  ["rest", "普休"], ["no-night", "不夜"],
];
const eastColumnIds = new Set([
  "xray-report-east", "xray-shooting-east", "ct-scan-east", "ct-report-east", "us-room-1-east", "us-room-2-east", "us-echo-east", "us-coordination-east",
  "night-east",
]);
// 东区X线报告、CT报告与夜班仅用于2027年起的周期，旧周期的表格和导出不增加空列。
const rules2027OnlyColumns = new Set(["xray-report-east", "ct-report-east", "night-east"]);
// 表格与Excel共用岗位配色；同类东区列使用更深的色阶。
const tableColumnPalette = {
  xray: { west: "#fcf8ed", east: "#f2e4c5", westHeader: "#f3e8cc", eastHeader: "#e8d4a5" },
  ct: { west: "#f0f5fb", east: "#dbe7f4", westHeader: "#dce8f6", eastHeader: "#bfd2e9" },
  us: { west: "#f1f5ee", east: "#dde7d6", westHeader: "#e1ebda", eastHeader: "#c4d7b7" },
  night: { west: "#f5f1fa", east: "#e6dcf2", westHeader: "#e6ddf2", eastHeader: "#d2c1e5" },
};

function campusOfColumn(columnId) {
  if (eastColumnIds.has(columnId)) return "east";
  if (/^(xray|ct|us)-/.test(columnId) || columnId === "night") return "west";
  return null;
}

function tableColumnModality(columnId) {
  if (columnId === "night" || columnId === "night-east" || columnId === "outpatient-night") return "night";
  return columnId.match(/^(xray|ct|us)-/)?.[1] || null;
}

function tableColumnFill(columnId) {
  return tableColumnPalette[tableColumnModality(columnId)]?.[campusOfColumn(columnId) || "west"] || "";
}

function tableColumnHeaderFill(columnId) {
  return tableColumnPalette[tableColumnModality(columnId)]?.[`${campusOfColumn(columnId) || "west"}Header`] || "";
}

function tableColumnLabel(columnId, label) {
  const campus = campusOfColumn(columnId);
  if (!campus) return label;
  return `${label.replace(/（[东西]区）$/, "")}（${campus === "east" ? "东区" : "西区"}）`;
}
/** 旧版「同列+院区标记」→ 东区独立列 */
const legacyEastColumnMap = {
  "xray-shooting": "xray-shooting-east",
  "ct-scan": "ct-scan-east",
  "us-room-1": "us-room-1-east",
  "us-room-4": "us-echo-east",
  "us-coordination-teaching": "us-coordination-east",
  "us-new-coordination": "us-coordination-east",
};

// 人员名单属于敏感信息，只保存在云端，登录后由 applyRoster 载入。
let groups = [];
let people = [];
let groupByPerson = new Map();
let groupStarts = new Set();
let thirdGrade = new Set();
let residents = new Set();
let assistants = new Set();
/** 夜班展示/落库顺序：高年级A→B→中年级→三年级→二年级→一年级→高级助理→中级助理→新人助理 */
let nightOrderRankByPerson = new Map();
/** 表格与导出的显示顺序：按级别从高到低。 */
let levelRankByPerson = new Map();
/** 助理热力图标签对应总表列，依据助理待排班人员名单。 */
let assistantManualColumns = {};
let xrayTeachingFirstYear = new Set();
let fixedAnnotationRules = [];
let weeklyQuotas = {};
let quotaExceptionKeys = new Set();
let latestRoster = null;
function applyRoster(roster, periodKey = "") {
  latestRoster = cloneData(roster || {});
  weeklyQuotas = roster.weeklyQuotas || {};
  quotaExceptionKeys = new Set((roster.quotaExceptions || []).map(({ person, weekStart }) => `${person}::${weekStart}`));
  const periodEnd = periodKey.split("_")[1];
  groups = (roster.groups || []).map(([group, names]) =>
    [group, names.filter(person => !periodEnd || isStaffActive(person, periodEnd))]
  ).filter(([, names]) => names.length);
  const namesOf = (...groupNames) => groups.filter(([group]) => groupNames.includes(group)).flatMap(([, names]) => names);
  people = groups.flatMap(([, names]) => names);
  groupByPerson = new Map(groups.flatMap(([group, names]) => names.map((name) => [name, group])));
  groupStarts = new Set(groups.slice(1).map(([, names]) => names[0]));
  thirdGrade = new Set(namesOf("三年级"));
  residents = new Set(namesOf("二年级", "一年级"));
  assistants = new Set(namesOf("老助理", "新助理"));
  nightOrderRankByPerson = new Map((roster.nightOrderTiers || []).flatMap((names, tierIndex) => (
    names.map((name, nameIndex) => [name, tierIndex * 100 + nameIndex])
  )));
  levelRankByPerson = buildLevelRanks(groups, nightOrderRankByPerson);
  assistantManualColumns = roster.assistantManualColumns || {};
  xrayTeachingFirstYear = new Set(roster.xrayTeachingFirstYear || []);
  fixedAnnotationRules = Array.isArray(roster.formalFixedAnnotations) ? roster.formalFixedAnnotations : [];
  configureUltrasound(roster.ultrasound || {});
  personSearchIndex = new Map(people.map((name) => [name, buildPersonSearchKeys(name)]));
}

const scanRooms = ["us-room-1", "us-room-2", "us-room-3", "us-room-4", "us-room-1-east", "us-room-2-east", "us-echo-east"];

function isStaffActive(person, dateKey) {
  const start = latestRoster?.staffRules?.[person]?.startDate;
  return !start || dateKey >= start;
}

function hasScanSupervisor(names) {
  return names.some(person => ["高级医师", "中级医师"].includes(groupByPerson.get(person)));
}

function staffRuleIssue(day, dateKey) {
  for (const [person, rule] of Object.entries(latestRoster?.staffRules || {})) {
    for (const [role, names] of Object.entries(day || {})) {
      if (!names.includes(person)) continue;
      if (!isStaffActive(person, dateKey)) return `${person}尚未入职`;
      if (rule.night === 0 && isNightColumn(role)) return `${person}只排白班`;
      if (rule.supervisedScan && rule.xrayWeekly && ["xray-shooting", "xray-shooting-east"].includes(role)) continue;
      if (rule.xrayMinimum && !["xray-shooting", "xray-shooting-east", "us-new-coordination",
          "us-coordination-teaching", "us-coordination-east", "rest", "no-night", "annual-leave", "expansion"].includes(role)) {
        return `${person}安排X线拍摄或超声统筹`;
      }
      if (rule.supervisedScan && !["rest", "no-night", "annual-leave", "expansion"].includes(role)
          && (!scanRooms.includes(role) || !hasScanSupervisor(names))) {
        const duties = rule.xrayWeekly ? "安排X线拍摄或超声扫查" : "只排超声扫查";
        return `${person}${duties}，超声须有高级医师或中级医师同屋`;
      }
    }
  }
  return "";
}

function buildPersonSearchKeys(name) {
  const syllables = Array.from(name).map((char) => PERSON_PINYIN[char] || "");
  return {
    initials: syllables.map((syllable) => syllable.charAt(0)).join(""),
    pinyin: syllables.join(""),
  };
}

function personMatchesQuery(name, raw = query) {
  const text = String(raw || "").trim();
  if (!text || !name) return false;
  if (name.includes(text)) return true;
  const ascii = text.toLowerCase();
  if (!/^[a-z]+$/.test(ascii)) return false;
  const keys = personSearchIndex.get(name) || buildPersonSearchKeys(name);
  return keys.initials.includes(ascii) || keys.pinyin.includes(ascii);
}

function matchedPeopleForQuery() {
  if (!String(query || "").trim()) return new Set();
  return new Set(people.filter((name) => personMatchesQuery(name)));
}

function scrollToSearchMatch() {
  const chip = document.querySelector("#schedule-table .person-chip.match");
  if (!chip) return;
  chip.scrollIntoView({ block: "nearest", inline: "nearest" });
}

const fixedAnnotationDisplay = {
  rest: { marker: "休", category: "rest", label: "普休" },
  management: { marker: "管", category: "other", label: "管理" },
  outpatient: { marker: "门", category: "other", label: "门诊白班" },
  "outpatient+night": { marker: "门夜", category: "outpatient-double", label: "门诊白班＋门诊夜班" },
  day: { marker: "班", category: "none", label: "固定出勤" },
};

function fixedAnnotationsForDates(dateKeys) {
  const marks = {};
  for (const rule of fixedAnnotationRules) {
    if (!rule || !groupByPerson.has(rule.person) || !Object.hasOwn(fixedAnnotationDisplay, rule.mark)) continue;
    if (!Number.isInteger(rule.weekday) || rule.weekday < 0 || rule.weekday > 6) continue;
    const anchor = rule.alternateFrom ? Date.parse(`${rule.alternateFrom}T00:00:00Z`) : null;
    if (anchor !== null && !Number.isFinite(anchor)) continue;
    for (const dateKey of dateKeys) {
      const date = new Date(`${dateKey}T00:00:00Z`);
      if (date.getUTCDay() !== rule.weekday) continue;
      if (anchor !== null && (date.getTime() - anchor) % (14 * 86400000) !== 0) continue;
      marks[`${rule.person}::${dateKey}`] = rule.mark;
    }
  }
  return marks;
}

function pendingFixedAnnotation(ruleMark, storedPreference, manualPreference, shifts) {
  if (!ruleMark || !storedPreference || (manualPreference && manualPreference !== ruleMark)) return null;
  if (!shifts.length) {
    return storedPreference === ruleMark ? fixedAnnotationDisplay[ruleMark] : null;
  }
  if (ruleMark !== "outpatient+night" || shifts.length !== 1) return null;
  if (storedPreference !== ruleMark && manualPreference !== ruleMark) return null;
  if (shifts[0] === "outpatient") return { label: "门诊夜班（待排）" };
  if (shifts[0] === "outpatient-night") return { label: "门诊白班（待排）" };
  return null;
}
const assistantDailyCaps = {
  "xray-teaching": 2,
  "xray-shooting": 2,
  "ct-scan-teaching": 1,
  "ct-scan": 2,
  "ct-scan-east": 1,
  "xray-shooting-east": 2,
  "us-coordination-east": 1,
};
const dailyCaps2027 = {
  "ct-scan": 4, "xray-shooting": 2, "xray-shooting-east": 1, "ct-scan-east": 1, "us-coordination-east": 2,
  "us-room-1": 3, "us-room-3": 3,
};

function isRules2027Period(periodKey = currentPeriodKey) {
  return String(periodKey || "").slice(0, 10) >= "2027-01-01";
}

// 停排日不计周配额，允许热力图云标注和总表人工拖入。
function closureLabel(dateKey) {
  const closures = currentVersion?.payload?.closures;
  if (!Array.isArray(closures)) return "";
  return closures.find(({ start, end }) => dateKey >= start && dateKey <= end)?.label || "";
}

function coordinationCapacity(dateKey) {
  if (isRules2027Period()) return 6;
  const weekday = new Date(`${dateKey}T00:00:00`).getDay();
  return weekday === 0 || weekday === 6 ? 6 : 5;
}

function xrayReportConflictColumns(dateKey) {
  if (!isRules2027Period()) return [];
  const day = schedule[dateKey] || {};
  const ids = ["xray-report", "xray-report-east"];
  const count = ids.reduce((total, id) => total + (day[id]?.length || 0), 0);
  return count > 1 ? ids.filter(id => day[id]?.length) : [];
}

function overCapacityColumns(dateKey) {
  const day = schedule[dateKey] || {};
  const columns = Object.entries(isRules2027Period() ? dailyCaps2027 : assistantDailyCaps)
    .filter(([columnId, cap]) => (day[columnId] || []).length > cap)
    .map(([columnId]) => columnId);
  const coordinationCount = new Set([...(day['us-coordination-teaching'] || []), ...(day['us-new-coordination'] || [])]).size;
  if (coordinationCount > coordinationCapacity(dateKey)) columns.push('us-coordination');
  return columns;
}

// 未列入级别表的人员（如新入职）排在同组已列人员之后；整组都未列入时排在最后。
function buildLevelRanks(groupList, tierRanks) {
  return new Map(groupList.flatMap(([, names], groupIndex) => {
    const known = names.filter((name) => tierRanks.has(name)).map((name) => tierRanks.get(name));
    const base = known.length ? Math.max(...known) : 9000 + groupIndex;
    return names.map((name, index) => [name, tierRanks.get(name) ?? base + (index + 1) / 1000]);
  }));
}

function sortByLevel(names) {
  const rank = (name) => levelRankByPerson.get(name) ?? Infinity;
  return [...names].sort((left, right) => (rank(left) === rank(right) ? 0 : rank(left) - rank(right)));
}

const cellOrderSeparator = "、";

// 默认按级别排；手动排过的格子沿用手动顺序，之后新加入的人按级别插入。
function orderCellNames(dateKey, columnId, names) {
  const sorted = sortByLevel(names);
  const saved = cellOrders[`${dateKey}::${columnId}`];
  if (!saved) return sorted;
  const present = new Set(names);
  const ordered = saved.split(cellOrderSeparator).filter((name) => present.has(name));
  const placed = new Set(ordered);
  const rank = (name) => levelRankByPerson.get(name) ?? Infinity;
  for (const name of sorted) {
    if (placed.has(name)) continue;
    const next = ordered.findIndex((other) => rank(other) > rank(name));
    ordered.splice(next < 0 ? ordered.length : next, 0, name);
    placed.add(name);
  }
  return ordered;
}

function sortNightRoster(names) {
  return names
    .map((name, index) => ({ name, index }))
    .sort((left, right) => (
      (nightOrderRankByPerson.get(left.name) ?? 9000) - (nightOrderRankByPerson.get(right.name) ?? 9000)
      || left.index - right.index
    ))
    .map((item) => item.name);
}

function normalizeNightRosters(scheduleData = schedule) {
  let changed = false;
  for (const day of Object.values(scheduleData || {})) {
    for (const id of ["night", "night-east"]) {
      if (!Array.isArray(day?.[id]) || !day[id].length) continue;
      const sorted = sortNightRoster(day[id]);
      if (sorted.join("\0") !== day[id].join("\0")) {
        day[id] = sorted;
        changed = true;
      }
    }
  }
  return changed;
}
const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
const workloadChartSeries = [
  ["xray", "X线", "rgba(242, 194, 0, 0.92)", (columnId) => columnId.startsWith("xray-")],
  ["ct", "CT/MRI", "rgba(15, 66, 148, 0.82)", (columnId) => columnId.startsWith("ct-")],
  ["us-abdomen", "腹超", "rgba(34, 160, 120, 0.80)", (columnId) => ["us-room-1", "us-room-2", "us-room-3", "us-room-1-east", "us-room-2-east"].includes(columnId)],
  ["us-echo", "心超", "rgba(221, 40, 122, 0.78)", (columnId) => columnId === "us-room-4" || columnId === "us-echo-east"],
  ["us-coordination", "超声统筹", "rgba(124, 92, 191, 0.82)", (columnId) => columnId === "us-coordination-teaching" || columnId === "us-new-coordination" || columnId === "us-coordination-east"],
];
const campusChartSeries = [
  ["west", "西区", "rgba(0, 144, 242, 0.78)"],
  ["east", "东区", "rgba(34, 160, 120, 0.82)"],
];
const echoChartGroups = new Set(["二年级", "一年级"]);
const echoChartSeries = [
  ["weekday", "非周末心超屋", "rgba(221, 40, 122, 0.62)"],
  ["weekend", "周末心超屋", "rgba(136, 19, 55, 0.90)"],
];
const xrayReportChartGroups = new Set(["二年级"]);
const xrayReportChartSeries = [
  ["weekday", "非周末X线报告", "rgba(245, 158, 11, 0.72)"],
  ["weekend", "周末X线报告", "rgba(180, 83, 9, 0.90)"],
];
function scheduleWithinPeriod(data, periodKey) {
  const [start, end] = String(periodKey || "").split("_");
  if (!start || !end) return cloneData(data || {});
  const entries = Object.entries(data || {}).filter(([date]) => date >= start && date <= end);
  return cloneData(Object.fromEntries(entries));
}

function migrateEastColumns(scheduleData, campuses) {
  if (!campuses || !Object.keys(campuses).length) return scheduleData;
  Object.keys(scheduleData).forEach((dateKey) => {
    const day = scheduleData[dateKey];
    if (!day) return;
    Object.entries(legacyEastColumnMap).forEach(([westId, eastId]) => {
      const westNames = day[westId] || [];
      if (!westNames.length) return;
      const stay = [];
      const move = [];
      westNames.forEach((name) => {
        if (campuses[`${dateKey}::${name}`] === "east") move.push(name);
        else stay.push(name);
      });
      if (!move.length) return;
      day[westId] = stay;
      day[eastId] = [...new Set([...(day[eastId] || []), ...move])];
    });
  });
  return scheduleData;
}

const LEGACY_LOCAL_DATA_KEYS = [
  "department-schedule.local-versions.v1",
  "department-schedule.local-draft.v1",
];
let schedule = {};
let preferences = {};
let manualPreferences = {};
let versions = [];
let currentVersion = null;
let currentPeriodKey = "";
let query = "";
let personSearchIndex = new Map();
const PERSON_PINYIN = {
  "一":"yi","丛":"cong","凡":"fan","于":"yu","亦":"yi","付":"fu","伊":"yi","俊":"jun","倩":"qian",
  "兆":"zhao","全":"quan","军":"jun","冯":"feng","刘":"liu","利":"li","博":"bo","可":"ke","吴":"wu",
  "姝":"shu","娜":"na","婕":"jie","婷":"ting","嫣":"yan","子":"zi","安":"an","家":"jia","川":"chuan",
  "张":"zhang","彭":"peng","徐":"xu","志":"zhi","思":"si","怡":"yi","慜":"min","慧":"hui","懿":"yi",
  "成":"cheng","戴":"dai","扬":"yang","明":"ming","晓":"xiao","曲":"qu","李":"li","杨":"yang","杰":"jie",
  "析":"xi","林":"lin","梁":"liang","梅":"mei","榕":"rong","欣":"xin","段":"duan","江":"jiang","沈":"shen",
  "涵":"han","淳":"chun","烨":"ye","爽":"shuang","王":"wang","珊":"shan","琪":"qi","琳":"lin","琰":"yan",
  "瑞":"rui","璇":"xuan","璐":"lu","白":"bai","睿":"rui","祥":"xiang","秋":"qiu","竻":"le","艺":"yi",
  "芳":"fang","芷":"zhi","苏":"su","若":"ruo","莹":"ying","萌":"meng","蕊":"rui","蓝":"lan","蕾":"lei",
  "袁":"yuan","诗":"shi","赵":"zhao","越":"yue","路":"lu","轩":"xuan","邢":"xing","邈":"miao","邝":"kuang",
  "金":"jin","铭":"ming","镜":"jing","闫":"yan","闻":"wen","阳":"yang","陈":"chen","雨":"yu","雪":"xue",
  "雯":"wen","马":"ma","龙":"long",
};
let heatmapChart = null;
let roomChart = null;
let echoStatsChart = null;
let echoStatsSnapshot = { people: [], counts: new Map() };
let xrayReportStatsChart = null;
let xrayReportStatsSnapshot = { people: [], counts: new Map() };
let echoHistoryRequestId = 0;
let echoHistoryLoading = false;
let echoHistoryError = false;
let weekendStatsChart = null;
let campusStatsChart = null;
let extraTableColumnsExpanded = false;
let tableCampus = "all";
const collapsibleTableColumns = new Set(["outpatient", "management", "annual-leave", "expansion"]);
const extraColumnsToggleId = "__extra-toggle__";
let heatmapCampus = "all";
/** 手动调整过的格内顺序：`日期::显示列` → 以顿号连接的姓名。 */
let cellOrders = {};
let tableMoveSource = null;
let tableDragActive = false;
let dropHighlightSource = null;
let activeDropCell = null;
let reorderHighlightChip = null;
let tableChartRefreshPending = false;
let tableStatus = "";
let heatmapSwapSource = null;
let heatmapSwapMode = "white";
let heatmapSwapStatus = "";
let lastHeatmapPointClickAt = 0;
let annotationMode = "";
let annotationStatus = "";
let annotationSaveQueue = Promise.resolve();
let annotationSaveRevision = 0;
let versionLoadRevision = 0;
let heatmapLayoutKey = "";
let isAuthenticated = false;
let canEdit = false;
let ultrasoundSupervisionEnabled = false;
let supervisionWarnings = [];
const annotationsByPeriod = new Map();
const manualAnnotationsByPeriod = new Map();
const manualAnnotationSourceErrors = new Set();
const boundaryByPeriod = new Map();
const inFlightVersionFetches = new Map();

const dateLabel = (dateKey) => {
  const date = new Date(`${dateKey}T00:00:00`);
  return { date, day: `${date.getMonth() + 1}月${date.getDate()}日`, weekday: `周${weekdays[date.getDay()]}` };
};

function personClass(person) {
  if (thirdGrade.has(person)) return "third";
  if (groupByPerson.get(person) === "一年级") return "first-year";
  if (["新助理", "初级技师"].includes(groupByPerson.get(person))) return "new-assistant";
  if (residents.has(person)) return "resident";
  if (assistants.has(person)) return "assistant";
  return "physician";
}

function updateAccessModeUI() {
  document.body.classList.toggle("is-guest", !canEdit);
  const badge = document.querySelector("#access-mode-badge");
  const accessButton = document.querySelector("#access-mode-button");
  const account = isAuthenticated ? (globalThis.ScheduleApi?.currentAccount?.() || "") : "";
  badge.textContent = canEdit ? (account ? `账号 ${account}` : "管理账号") : isAuthenticated ? "游客账号 · 只读" : "未登录";
  badge.classList.toggle("is-editor", canEdit);
  accessButton.textContent = isAuthenticated ? "退出登录" : "登录";
  const saveButton = document.querySelector("#save-version-button");
  if (saveButton) {
    saveButton.disabled = !canEdit;
    saveButton.title = canEdit ? "另存为新的云端版本号" : "只读模式";
  }
  for (const selector of ["#import-button", "#export-button", "#ics-export-button"]) {
    document.querySelector(selector).disabled = !canEdit;
  }
  updatePeriodNav();
  document.querySelectorAll("#annotation-buttons button").forEach((button) => {
    button.disabled = !canEdit;
  });
  const isAdmin = canEdit && account === "admin";
  document.querySelector("#rename-version-button").hidden = !isAdmin;
  document.querySelector("#delete-version-button").hidden = !isAdmin;
  document.querySelector("#recycle-bin-button").hidden = !isAdmin;
  updateUndoButtons();
  tableMoveSource = null;
  heatmapSwapSource = null;
  tableStatus = "";
  heatmapSwapStatus = "";
  if (Object.keys(schedule).length) {
    renderTable();
    renderHeatmap();
  }
}

function applyScheduleSession(session) {
  isAuthenticated = session?.authenticated === true;
  canEdit = isAuthenticated && session.canEdit !== false;
  annotationMode = "";
  updateAccessModeUI();
  updateAnnotationToolbar();
}

async function signInToSchedule() {
  if (!globalThis.ScheduleApi) throw new Error("排班云端接口未加载");
  let session = await globalThis.ScheduleApi.checkSession();
  if (!session?.authenticated) {
    await globalThis.ScheduleApi.ensureAccess();
    session = await globalThis.ScheduleApi.checkSession();
  }
  if (!session?.authenticated) throw new Error("登录未能建立，请重试");
  applyScheduleSession(session);
}

async function enterEditorMode() {
  if (!isAuthenticated) await signInToSchedule();
  return canEdit;
}

async function toggleAccessMode() {
  const button = document.querySelector("#access-mode-button");
  const originalText = button.textContent;
  try {
    button.disabled = true;
    if (isAuthenticated) {
      try { sessionStorage.removeItem(lastScheduleViewKey); } catch { /* 浏览器可能禁用了会话存储 */ }
      globalThis.ScheduleApi?.clearAccess();
      window.location.reload();
      return;
    } else {
      button.textContent = "登录中…";
      await init();
    }
    annotationMode = "";
    updateAccessModeUI();
    updateAnnotationToolbar();
  } catch (error) {
    annotationStatus = error.message === "已取消设备配对" ? "已取消管理员登录" : `登录失败：${error.message || "请稍后重试"}`;
    updateAnnotationToolbar();
  } finally {
    button.disabled = false;
    if (button.textContent === "登录中…") button.textContent = originalText;
  }
}

const coordinationColumnId = "us-coordination";
const coordinationSourceColumns = ["us-coordination-teaching", "us-new-coordination"];
const coordinationColumnFor = (person) => groupByPerson.get(person) === "新助理" ? "us-new-coordination" : "us-coordination-teaching";
const coordinationEntries = (day) => coordinationSourceColumns.flatMap((columnId) => (day?.[columnId] || []).map((name) => ({ name, columnId })));
const storedColumnId = (columnId, person) => columnId === coordinationColumnId ? coordinationColumnFor(person) : columnId;

// 总表与导出不单列超声报告。超声统筹带教与新人统筹合并显示。
function scheduleTableColumns({ forExcel = false } = {}) {
  return columns
    .filter(([id]) => id !== "rest" && id !== "no-night" && id !== "us-new-coordination" && id !== "us-report"
      && (forExcel || id !== "outpatient-night")
      && (!isRules2027Period() || (id !== "xray-teaching" && id !== "ct-scan-teaching"))
      && (!rules2027OnlyColumns.has(id) || isRules2027Period()))
    .map(([id, label]) => {
      if (id === "us-coordination-teaching") return [coordinationColumnId, tableColumnLabel(coordinationColumnId, "超声统筹")];
      return [id, tableColumnLabel(id, label)];
    })
    .sort(([left], [right]) => ({ west: 0, east: 2 }[campusOfColumn(left)] ?? 1)
      - ({ west: 0, east: 2 }[campusOfColumn(right)] ?? 1));
}

function columnIdFromTableLabel(label) {
  const text = String(label || "").trim().replace(/超声([一二三四])号屋/, (_, n) => `超声${"一二三四".indexOf(n) + 1}号屋`);
  if (text === "门诊白班/跟诊") return "outpatient";
  return scheduleTableColumns({ forExcel: true }).find(([, title]) => title === text)?.[0]
    || (text === "超声统筹" ? coordinationColumnId : columns.find(([, title]) => title === text)?.[0]);
}

function applyUltrasoundAllocation() {
  if (!ultrasoundSupervisionEnabled) {
    supervisionWarnings = [];
    return 0;
  }
  const result = allocateUltrasoundReports(schedule, { preferPengColocation: false });
  supervisionWarnings = result.unassigned;
  return result.moves.length;
}

function extraTableColumnsVisible() {
  if (tableCampus === "west") return true;
  if (tableCampus !== "all") return false;
  if (extraTableColumnsExpanded) return true;
  if (!query) return false;
  return Object.values(schedule).some((day) => [...collapsibleTableColumns].some((columnId) => (
    (day?.[columnId] || []).some((name) => personMatchesQuery(name))
  )));
}

function renderTable(dateKeys = null) {
  closeShiftMenu();
  hideShiftTrash();
  dropHighlightSource = null;
  activeDropCell = null;
  reorderHighlightChip = null;
  const table = document.querySelector("#schedule-table");
  const dates = Object.keys(schedule).sort();
  const panes = [...table.querySelectorAll("[data-schedule-pane]")].map((pane) => {
    const body = pane.querySelector("tbody");
    const rows = dateKeys ? new Map([...body.querySelectorAll("tr[data-date]")].map(row => [row.dataset.date, row])) : null;
    return { pane, body, rows };
  });
  const partial = Boolean(dateKeys) && panes.every(({ rows }) =>
    rows.size === dates.length && dates.every(dateKey => rows.has(dateKey)));
  const changedDates = new Set(dateKeys || []);
  if (partial) {
    table.classList.toggle("is-move-active", Boolean(tableMoveSource));
    table.querySelectorAll('.is-drop-eligible, .is-drop-occupied, .is-drop-active, .is-drop-valid, .is-drop-invalid, .is-drag-source, .is-reorder-before, .is-reorder-after').forEach(node => {
      node.classList.remove('is-drop-eligible', 'is-drop-occupied', 'is-drop-active', 'is-drop-valid', 'is-drop-invalid', 'is-drag-source', 'is-reorder-before', 'is-reorder-after');
    });
  } else {
    table.classList?.toggle("is-move-active", Boolean(tableMoveSource));
  }
  const conflictKeys = getWhiteShiftConflictKeys();
  const showExtraColumns = extraTableColumnsVisible();
  const tableColumns = scheduleTableColumns().filter(([id]) => showExtraColumns || !collapsibleTableColumns.has(id));
  const dropWarningDates = warnedDropDates(tableMoveSource);
  if (!partial) {
    const weekGaps = dates.slice(0, -1).filter(dateKey => dateLabel(dateKey).date.getDay() === 0).length;
    table.style.setProperty("--schedule-rows", dates.length + weekGaps + 2);
  }
  for (const { pane, body, rows } of panes) {
    const campus = pane.dataset.schedulePane;
    const isDates = campus === "dates";
    const isEast = campus === "east";
    pane.hidden = !isDates && tableCampus !== "all" && tableCampus !== campus;
    let paneColumns = isDates ? [] : tableColumns.filter(([id]) => eastColumnIds.has(id) === isEast);
    if (!isDates && !isEast && tableCampus === "all") paneColumns = [...paneColumns, [extraColumnsToggleId, ""]];
    if (!partial) {
      pane.style.setProperty("--schedule-columns", paneColumns.length || 1);
      if (!isDates) {
        pane.style.gridTemplateColumns = paneColumns.map(([id]) => (
          id === extraColumnsToggleId ? "var(--toggle-width, 18px)" : "minmax(70px, max-content)"
        )).join(" ") || "minmax(70px, max-content)";
      }
      const header = isDates ? '<th class="date-head" scope="col">日期</th>' : paneColumns.map(([id, label]) => {
        if (id === extraColumnsToggleId) {
          return `<th scope="col" class="extra-toggle-head"><button type="button" class="extra-columns-toggle" aria-expanded="${showExtraColumns}" aria-label="${showExtraColumns ? "收起门诊、管理、年假、拓展" : "展开门诊、管理、年假、拓展"}">${showExtraColumns ? "‹" : "›"}</button></th>`;
        }
        return `<th scope="col" class="${isEast ? "east-head" : "west-head"}">${label.replace(/（[东西]区）$/, "")}</th>`;
      }).join("");
      const campusTitle = isDates
        ? '<th class="date-head campus-title" scope="col"></th>'
        : `<th class="campus-title ${isEast ? "east-title" : "west-title"}" scope="colgroup"><span>${isEast ? "东区" : "西区"}</span></th>`;
      pane.querySelector("thead").innerHTML = `<tr class="campus-title-row">${campusTitle}</tr><tr>${header}</tr>`;
    }
    const renderedRows = [];
    for (const [index, dateKey] of dates.entries()) {
      if (partial && !changedDates.has(dateKey)) continue;
      const { date, day, weekday } = dateLabel(dateKey);
      const weekend = date.getDay() === 0 || date.getDay() === 6;
      const weekEnd = date.getDay() === 0 && index < dates.length - 1;
      const reportConflicts = xrayReportConflictColumns(dateKey);
      const cells = paneColumns.map(([id], columnIndex) => {
        if (id === extraColumnsToggleId) {
          return `<td class="extra-toggle-cell" title="${showExtraColumns ? "收起门诊、管理、年假、拓展" : "展开门诊、管理、年假、拓展"}"></td>`;
        }
        const isCoordination = id === coordinationColumnId;
        const coordinationCount = isCoordination ? new Set(coordinationEntries(schedule[dateKey]).map(item => item.name)).size : 0;
        const coordinationOver = isCoordination && coordinationCount > coordinationCapacity(dateKey);
        const roster = isCoordination ? coordinationEntries(schedule[dateKey]) : null;
        const rawNames = roster ? roster.map(({ name }) => name) : (schedule[dateKey][id] || []);
        const names = orderCellNames(dateKey, id, rawNames);
        const eligible = tableMoveSource && canMoveAssignment(tableMoveSource, dateKey, id);
        const nightLike = isNightColumn(id);
        const columnOf = (name) => roster?.find((item) => item.name === name)?.columnId || id;
        const chip = (name) => `<span draggable="${canEdit ? "true" : "false"}" data-person="${name}" data-date="${dateKey}" data-column="${columnOf(name)}" class="person-chip ${personClass(name)} ${personMatchesQuery(name) ? "match" : ""} ${!nightLike && conflictKeys.has(`${dateKey}::${name}`) ? "is-conflict" : ""} ${tableMoveSource?.person === name && tableMoveSource?.dateKey === dateKey && tableMoveSource?.columnId === columnOf(name) ? "is-drag-source" : ""}" ${!nightLike && conflictKeys.has(`${dateKey}::${name}`) ? `title="${name}当日存在多个白班"` : ""}>${displayReportName(name, columnOf(name))}</span>`;
        const entries = ultrasoundSupervisionEnabled && id.startsWith("us-room-") ? roomRosterEntries(schedule[dateKey], id, names) : names.map((name) => [name]);
        const content = entries.map((entry) => entry.length > 1
          ? `<span class="supervision-pair">${entry.map(chip).join("")}</span>`
          : chip(entry[0])).join("");
        const reportConflict = reportConflicts.includes(id);
        const cellTitle = isCoordination ? `title="统筹${coordinationCount}人，上限${coordinationCapacity(dateKey)}人"`
          : reportConflict ? 'title="东、西区X线报告合计每天最多1人"' : "";
        return `<td data-date="${dateKey}" data-column="${id}" ${cellTitle} class="${nightLike ? "night-cell" : ""} ${eastColumnIds.has(id) ? "east-cell" : ""} ${!campusOfColumn(id) ? "shared-cell" : ""} ${isEast && columnIndex === 0 ? "east-start" : ""} ${query && names.some((name) => personMatchesQuery(name)) ? "has-search-match" : ""} ${eligible ? "is-drop-eligible" : ""} ${eligible && dropWarningDates.has(dateKey) ? 'is-drop-occupied' : ''} ${coordinationOver ? 'coordination-capacity-conflict' : ''} ${reportConflict ? 'xray-report-conflict' : ''}">${names.length ? content : `<span class="empty-cell">—</span>`}</td>`;
      }).join("");
      const subtitle = closureLabel(dateKey) || weekday;
      const rowContent = isDates ? `<th scope="row"><strong>${day}</strong><span>${subtitle}</span></th>` : cells;
      if (partial) {
        rows.get(dateKey).innerHTML = rowContent;
        continue;
      }
      const row = `<tr data-date="${dateKey}" class="${weekend ? "weekend" : ""}">${rowContent}</tr>`;
      renderedRows.push(row);
      if (weekEnd) renderedRows.push(`<tr class="week-gap" aria-hidden="true"><td colspan="${paneColumns.length || 1}"></td></tr>`);
    }
    if (!partial) body.innerHTML = renderedRows.join("");
  }
  updateTableStatus(conflictKeys);
}

function updateTableStatus(conflictKeys = getWhiteShiftConflictKeys()) {
  const status = document.querySelector("#table-filter-state");
  const conflictMessage = conflictKeys.size ? ` · ${conflictKeys.size}处同日多白班冲突` : "";
  const supervisionMessage = supervisionWarnings.length ? ` · ${supervisionWarnings.length}名报告人员待配带教` : "";
  const matched = matchedPeopleForQuery();
  const searchMessage = !query ? ""
    : matched.size === 0 ? `未找到“${query}” · `
      : matched.size <= 3 ? `已高亮 ${[...matched].join("、")} · `
        : `已高亮 ${matched.size} 人 · `;
  status.textContent = `${searchMessage}${tableStatus}${conflictMessage}${supervisionMessage}`;
  status.classList.toggle("has-conflicts", conflictKeys.size > 0);
}

function queueTableChartRefresh() {
  if (tableChartRefreshPending) return;
  tableChartRefreshPending = true;
  window.requestAnimationFrame(() => {
    tableChartRefreshPending = false;
    renderHeatmap();
    queueLiveChartsRefresh();
  });
}

function isNightColumn(columnId) {
  return columnId === "night" || columnId === "night-east" || columnId === "outpatient-night";
}

function hasDepartmentNight(shifts) {
  return shifts.includes("night") || shifts.includes("night-east");
}

function nightShiftIdsFor(person, dateKey) {
  return ["night", "night-east", "outpatient-night"].filter((columnId) => schedule[dateKey]?.[columnId]?.includes(person));
}

function whiteShiftIdsFor(person, dateKey) {
  return Object.entries(schedule[dateKey] || {})
    .filter(([shiftId, names]) => (
      !isNightColumn(shiftId)
      && !["rest", "no-night"].includes(shiftId)
      && names.includes(person)
    ))
    .map(([shiftId]) => shiftId);
}

function getWhiteShiftConflictKeys() {
  const conflicts = new Set();
  Object.keys(schedule).forEach((dateKey) => {
    people.forEach((person) => {
      if (whiteShiftIdsFor(person, dateKey).length > 1) conflicts.add(`${dateKey}::${person}`);
    });
  });
  return conflicts;
}

// 总表允许人工覆盖排班规则。热力图换班仍按原规则校验。
function canMoveAssignment(source, targetDateKey, targetColumnId) {
  if (!canEdit || !source || !targetColumnId || !Object.hasOwn(schedule, targetDateKey)) return false;
  if (!schedule[source.dateKey]?.[source.columnId]?.includes(source.person)) return false;
  const day = schedule[targetDateKey];
  if (targetColumnId === coordinationColumnId) {
    return !coordinationSourceColumns.some(id => day[id]?.includes(source.person));
  }
  return columns.some(([id]) => id === targetColumnId) && !day[targetColumnId]?.includes(source.person);
}

function moveAssignment(source, targetDateKey, targetColumnId) {
  if (!canMoveAssignment(source, targetDateKey, targetColumnId)) return;
  const storedTarget = storedColumnId(targetColumnId, source.person);
  const undoSnapshot = captureScheduleSnapshot();
  schedule[source.dateKey][source.columnId] = (schedule[source.dateKey][source.columnId] || [])
    .filter((person) => person !== source.person);
  schedule[targetDateKey][storedTarget] = [...new Set([...(schedule[targetDateKey][storedTarget] || []), source.person])];
  if (hasDepartmentNight([storedTarget])) {
    schedule[targetDateKey][storedTarget] = sortNightRoster(schedule[targetDateKey][storedTarget]);
  }
  syncHeatmapPreference(source.person, source.dateKey);
  syncHeatmapPreference(source.person, targetDateKey);
  moveManualManagementAnnotation(source, targetDateKey, storedTarget);
  const targetLabel = targetColumnId === coordinationColumnId ? "超声统筹" : (columns.find(([id]) => id === storedTarget)?.[1] || storedTarget);
  tableStatus = `${source.person}已移至${dateLabel(targetDateKey).day}${targetLabel}`;
  tableMoveSource = null;
  heatmapSwapSource = null;
  heatmapSwapStatus = "排班已调整，正在自动同步…";
  renderTable([source.dateKey, targetDateKey]);
  queueTableChartRefresh();
  commitUndo(undoSnapshot);
  queueAnnotationSave();
  queueSilentScheduleSave("排班已调整，正在自动同步…");
}

function isSourceCell(source, cell) {
  return Boolean(source?.cellColumnId && cell
    && cell.dataset.date === source.dateKey
    && cell.dataset.column === source.cellColumnId);
}

// 只移除姓名所在的实际岗位。合并统筹列中的两个岗位分别存储。
function removeTableShift(source) {
  if (!canEdit || !source || source.versionId !== currentVersion?.id || !source.chip.isConnected) return;
  const { person, dateKey, columnId } = source;
  if (!schedule[dateKey]?.[columnId]?.includes(person)) return;
  const hadExtraColumns = extraTableColumnsVisible();
  const before = captureScheduleSnapshot();
  removePersonFromColumns(dateKey, person, id => id === columnId);
  syncHeatmapPreference(person, dateKey);
  if (columnId === 'management') moveManualManagementAnnotation(source, dateKey, null);
  tableMoveSource = null;
  heatmapSwapSource = null;
  heatmapSwapStatus = "";
  renderTable(hadExtraColumns === extraTableColumnsVisible() ? [dateKey] : null);
  queueTableChartRefresh();
  const entry = commitUndo(before);
  if (!entry) return;
  if (Object.keys(entry.redo.preferences).length || Object.keys(entry.redo.manualPreferences).length) queueAnnotationSave();
  queueSilentScheduleSave("已删除班次，正在自动同步…");
  showShiftNotice(source, entry);
}

// 同一格内拖动时，取指针所在或离指针最近的人员作为插入参照。
function reorderTarget(cell, person, clientX, clientY) {
  let best = null;
  for (const chip of cell.querySelectorAll(".person-chip")) {
    const rect = chip.getBoundingClientRect();
    const dx = Math.max(rect.left - clientX, 0, clientX - rect.right);
    const dy = Math.max(rect.top - clientY, 0, clientY - rect.bottom);
    const distance = dy * 1000 + dx;
    if (!best || distance < best.distance) best = { chip, distance, placeAfter: clientX > rect.left + rect.width / 2 };
  }
  return best && best.chip.dataset.person !== person ? best : null;
}

function updateReorderHighlight(target = null) {
  if (reorderHighlightChip && reorderHighlightChip !== target?.chip) {
    reorderHighlightChip.classList.remove("is-reorder-before", "is-reorder-after");
  }
  if (target) {
    target.chip.classList.toggle("is-reorder-before", !target.placeAfter);
    target.chip.classList.toggle("is-reorder-after", target.placeAfter);
  }
  reorderHighlightChip = target?.chip || null;
}

function reorderAssignment(source, targetPerson, placeAfter) {
  const { dateKey, cellColumnId, person } = source;
  const rawNames = cellColumnId === coordinationColumnId
    ? coordinationEntries(schedule[dateKey]).map(({ name }) => name)
    : (schedule[dateKey]?.[cellColumnId] || []);
  const names = orderCellNames(dateKey, cellColumnId, rawNames);
  const next = names.filter((name) => name !== person);
  const anchor = next.indexOf(targetPerson);
  if (!canEdit || anchor < 0 || !names.includes(person)) return;
  next.splice(placeAfter ? anchor + 1 : anchor, 0, person);
  const joined = next.join(cellOrderSeparator);
  const changed = joined !== names.join(cellOrderSeparator);
  tableMoveSource = null;
  if (changed) {
    const undoSnapshot = captureScheduleSnapshot();
    const key = `${dateKey}::${cellColumnId}`;
    // 拖回默认顺序时不再保留手动记录。
    if (joined === sortByLevel(rawNames).join(cellOrderSeparator)) delete cellOrders[key];
    else cellOrders[key] = joined;
    // 带教配对取决于存储顺序，需同步。
    if (ultrasoundSupervisionEnabled && cellColumnId.startsWith("us-room-")) {
      schedule[dateKey][cellColumnId] = next;
      queueTableChartRefresh();
    }
    commitUndo(undoSnapshot);
  }
  renderTable([dateKey]);
  if (changed) queueSilentScheduleSave("顺序已调整，正在自动同步…");
}

function warnedDropDates(source) {
  if (!source) return new Set();
  return new Set(Object.keys(schedule).filter(dateKey => {
    if (dateKey === source.dateKey) return false;
    const mark = parsePreference(preferences[`${source.person}::${dateKey}`]).content;
    return closureLabel(dateKey) || ["rest", "annual-leave", "expansion", "no-night"].includes(mark)
      || shiftsFor(source.person, dateKey).length > 0;
  }));
}

function updateDropHighlights(activeCell = null) {
  const tableEl = document.querySelector("#schedule-table");
  if (dropHighlightSource !== tableMoveSource) {
    dropHighlightSource = tableMoveSource;
    tableEl?.classList.toggle("is-move-active", Boolean(tableMoveSource));
    const dropWarningDates = warnedDropDates(tableMoveSource);
    document.querySelectorAll("#schedule-table tbody td").forEach((cell) => {
      const eligible = Boolean(tableMoveSource && canMoveAssignment(tableMoveSource, cell.dataset.date, cell.dataset.column));
      cell.classList.toggle("is-drop-eligible", eligible);
      cell.classList.toggle("is-drop-occupied", eligible && dropWarningDates.has(cell.dataset.date));
      cell.classList.remove("is-drop-active", "is-drop-valid", "is-drop-invalid");
    });
    document.querySelectorAll("#schedule-table .person-chip").forEach((chip) => {
      chip.classList.toggle("is-drag-source", Boolean(
        tableMoveSource
        && chip.dataset.person === tableMoveSource.person
        && chip.dataset.date === tableMoveSource.dateKey
        && chip.dataset.column === tableMoveSource.columnId
      ));
    });
    activeDropCell = null;
  }
  const next = tableMoveSource && activeCell?.dataset?.date ? activeCell : null;
  if (activeDropCell === next) return;
  activeDropCell?.classList.remove("is-drop-active", "is-drop-valid", "is-drop-invalid");
  if (next) {
    const valid = next.classList.contains("is-drop-eligible");
    next.classList.add("is-drop-active", valid ? "is-drop-valid" : "is-drop-invalid");
  }
  activeDropCell = next;
}

function shiftsFor(person, dateKey) {
  return Object.entries(schedule[dateKey] || {})
    .filter(([shiftId, names]) => names.includes(person) && shiftId !== "rest" && shiftId !== "no-night")
    .map(([shift]) => shift);
}

// 排班标签必须由当前版本的表格支持；跨版本的旧标注不能制造虚假班次。
function effectivePreference(raw, shifts) {
  const parsed = parsePreference(raw);
  const content = parsed.content;
  const supported = content === "rest" || content === "no-night" || content === "annual-leave" || content === "expansion"
    || (content === "management" && shifts.includes("management"))
    || (content === "outpatient-follow" && shifts.includes("outpatient"))
    || shifts.some((shift) => modalityOfColumn(shift) === content);
  return serializePreference({
    content: supported ? content : undefined,
    tone: hasDepartmentNight(shifts) ? "night" : undefined,
  });
}

function syncHeatmapPreference(person, dateKey) {
  const key = `${person}::${dateKey}`;
  const before = parsePreference(preferences[key] || "");
  const shifts = shiftsFor(person, dateKey);
  const sticky = before.content === "rest" || before.content === "no-night"
    || (before.content === "annual-leave" && manualPreferences[key] === "annual-leave");
  if (sticky) return;
  let content = sticky ? before.content : undefined;
  let tone;
  if (shifts.includes("outpatient-night")) {
    content = "outpatient-night";
    tone = undefined;
  } else if (shifts.length) {
    if (shifts.includes("annual-leave")) content = "annual-leave";
    else if (shifts.includes("expansion")) content = "expansion";
    else if (shifts.includes("management")) content = "management";
    else if (shifts.includes("outpatient")) content = before.content === "outpatient-follow" ? "outpatient-follow" : "outpatient";
    else if (shifts.some((shift) => shift.startsWith("xray-"))) content = "xray";
    else if (shifts.some((shift) => shift.startsWith("ct-"))) content = "ct";
    else if (shifts.some((shift) => shift.startsWith("us-"))) content = "us";
    tone = hasDepartmentNight(shifts) ? "night" : undefined;
  }
  const next = serializePreference({ content, tone });
  if (next) preferences[key] = next;
  else delete preferences[key];
}

function keepHeatmapMarksAfterImport(previousPreferences, dateKeys = Object.keys(schedule)) {
  preferences = cloneData(previousPreferences || {});
  for (const dateKey of dateKeys) {
    for (const person of people) {
      const before = parsePreference(preferences[`${person}::${dateKey}`] || "");
      if (before.content === "rest" || before.content === "no-night") continue;
      const shifts = shiftsFor(person, dateKey);
      if (!shifts.length) continue;
      syncHeatmapPreference(person, dateKey);
    }
  }
}

function cellStyle(shifts) {
  const operational = shifts.filter((shift) => !["night", "night-east", "annual-leave", "expansion", "management"].includes(shift));
  const hasNight = hasDepartmentNight(shifts);
  if (!shifts.length) return { category: "none", marker: "", hasNight, label: "无排班" };
  if (shifts.includes("annual-leave")) return { category: "other", marker: "年", hasNight, label: "年假" };
  if (shifts.includes("expansion")) return { category: "other", marker: "拓", hasNight, label: "拓展" };
  if (shifts.includes("management")) return { category: "other", marker: "管", hasNight, label: "管理" };
  if (shifts.includes("outpatient")) return { category: "other", marker: "门", hasNight, label: "门诊/跟诊" };
  if (shifts.includes("outpatient-night")) return { category: "night", marker: "门夜", hasNight: true, label: "门诊夜班" };
  if (operational.some((shift) => shift.startsWith("xray"))) return { category: "xray", marker: "X", hasNight, label: "X线" };
  if (operational.some((shift) => shift.startsWith("ct"))) return { category: "ct", marker: "CT", hasNight, label: "CT/MRI" };
  if (operational.some((shift) => shift.startsWith("us"))) return { category: "us", marker: "US", hasNight, label: "超声" };
  return { category: hasNight ? "night" : "other", marker: hasNight ? "夜" : "", hasNight, label: hasNight ? "夜班" : "其它" };
}

function parsePreference(raw) {
  if (!raw) return {};
  const contentValues = new Set(["annual-leave", "rest", "xray", "ct", "us", "outpatient", "outpatient-night", "outpatient-follow", "expansion", "no-night", "management"]);
  const exclusiveValues = new Set(["annual-leave", "rest", "expansion"]);
  let content;
  let tone;
  raw.split("+").map((part) => part === "work" ? "day" : part).forEach((part) => {
    if (part === "day" || part === "night") tone = part;
    else if (contentValues.has(part)) content = part;
  });
  if (exclusiveValues.has(content)) return { content };
  if (content === "no-night" && tone === "night") tone = undefined;
  return { content, tone };
}

const annotationLabels = {
  day: "白班", night: "夜班", xray: "X线", ct: "CT/MRI", us: "超声",
  outpatient: "门诊", "outpatient-night": "门诊夜班", "outpatient-follow": "跟诊", "annual-leave": "年假", rest: "普休",
  expansion: "拓展", "no-night": "不夜", management: "管理", blank: "删除排班", cancel: "取消指定",
};

const manualAssignModes = new Set(["night", "xray", "ct", "us", "outpatient", "outpatient-night", "outpatient-follow", "annual-leave", "management", "expansion"]);
function assistantManualColumn(person, mode) {
  return assistantManualColumns[person]?.[mode] || "";
}

function modalityOfColumn(columnId) {
  if (columnId === "night-east") return "night";
  if (columnId.startsWith("xray-")) return "xray";
  if (columnId.startsWith("ct-")) return "ct";
  if (columnId.startsWith("us-")) return "us";
  if (columnId === "night" || columnId === "outpatient" || columnId === "outpatient-night" || columnId === "annual-leave" || columnId === "management" || columnId === "expansion" || columnId === "rest" || columnId === "no-night") return columnId;
  return "";
}

function personWorksEast(person) {
  if (heatmapCampus !== "all") return heatmapCampus === "east";
  return Object.values(schedule).some(day => Object.entries(day).some(([id, names]) => eastColumnIds.has(id) && names.includes(person)));
}

function manualColumnFor(person, mode, dateKey) {
  const rule = latestRoster?.staffRules?.[person];
  if (rule?.night === 0 && isNightColumn(mode)) return "";
  if (rule?.supervisedScan && rule.xrayWeekly && mode === "xray") {
    return personWorksEast(person) ? "xray-shooting-east" : "xray-shooting";
  }
  if (rule?.supervisedScan && ["us", "ct", "xray", "outpatient", "outpatient-follow", "management"].includes(mode)) {
    if (mode !== "us") return "";
    const day = schedule[dateKey] || {};
    return scanRooms.find(room => day[room]?.includes(person))
      || scanRooms.find(room => (heatmapCampus === "all" || campusOfColumn(room) === heatmapCampus)
        && hasScanSupervisor(day[room] || [])) || "";
  }
  if (rule?.xrayMinimum && mode === "ct") return "";
  if (isRules2027Period() && ["xray", "ct", "us"].includes(mode)) {
    const east = personWorksEast(person);
    if (assistants.has(person)) {
      if (mode === "us") return east ? "us-coordination-east" : coordinationColumnFor(person);
      return (mode === "ct" ? "ct-scan" : "xray-shooting") + (east ? "-east" : "");
    }
    if (mode === "xray") return east ? "xray-report-east" : "xray-report";
    if (mode === "ct") return east ? "ct-report-east" : groupByPerson.get(person) === "高级医师" ? "ct-review" : "ct-report";
    return east ? "us-room-1-east" : "us-room-1";
  }
  if (mode === "night") return isRules2027Period() && personWorksEast(person) ? "night-east" : "night";
  if (mode === "outpatient" || mode === "outpatient-follow") return "outpatient";
  if (mode === "outpatient-night") return "outpatient-night";
  if (mode === "annual-leave") return "annual-leave";
  if (mode === "management") return "management";
  if (mode === "expansion") return "expansion";
  if (mode === "rest") return "rest";
  if (mode === "no-night") return "no-night";
  if (assistantManualColumns[person]) return assistantManualColumn(person, mode);
  const group = groupByPerson.get(person) || "";
  if (mode === "xray") {
    if (xrayTeachingFirstYear.has(person)) return "xray-teaching";
    if (group === "一年级") return "xray-shooting";
    return "xray-report";
  }
  if (mode === "ct") {
    if (group === "高级医师") return "ct-review";
    if (group === "二年级") return "ct-scan";
    if (group === "一年级") return "ct-scan";
    return "ct-report";
  }
  if (mode === "us") {
    if (group === "一年级" && !xrayTeachingFirstYear.has(person)) return "us-report";
    return "us-room-1";
  }
  return "";
}
let scheduleSaveTimer = null;
let scheduleSaveQueue = Promise.resolve();
let scheduleSaveRevision = 0;
let scheduleSaving = false;
let annotationSaveTimer = 0;
let annotationSyncing = false;
let collabApplying = false;
let collabInFlight = false;
let liveChartsRefreshPending = false;
let syncedRevision = 0;
let syncedAnnotationAt = "";
let collabBase = { schedule: {}, preferences: {}, manualPreferences: {}, cellOrders: {} };
let collabTimer = 0;

function scheduleCellMap(data) {
  const cells = new Map();
  Object.entries(data || {}).forEach(([dateKey, day]) => {
    if (!day || typeof day !== "object") return;
    Object.entries(day).forEach(([columnId, names]) => {
      if (Array.isArray(names)) cells.set(`${dateKey}::${columnId}`, names.join("\0"));
    });
  });
  return cells;
}

function changedScheduleCells(base, current) {
  const left = scheduleCellMap(base);
  const right = scheduleCellMap(current);
  const diff = new Map();
  new Set([...left.keys(), ...right.keys()]).forEach((key) => {
    const before = left.get(key) || "";
    const after = right.get(key) || "";
    if (before !== after) diff.set(key, after);
  });
  return diff;
}

function applyScheduleCellDiff(target, diff) {
  diff.forEach((joined, key) => {
    const splitAt = key.indexOf("::");
    const dateKey = key.slice(0, splitAt);
    const columnId = key.slice(splitAt + 2);
    if (!target[dateKey]) target[dateKey] = {};
    const names = joined ? joined.split("\0") : [];
    if (names.length) target[dateKey][columnId] = names;
    else delete target[dateKey][columnId];
  });
}

function changedPreferenceEntries(base, current) {
  const diff = new Map();
  const keys = new Set([...Object.keys(base || {}), ...Object.keys(current || {})]);
  keys.forEach((key) => {
    const before = base?.[key] || "";
    const after = current?.[key] || "";
    if (before !== after) diff.set(key, after);
  });
  return diff;
}

function applyPreferenceDiff(target, diff) {
  diff.forEach((value, key) => {
    if (value) target[key] = value;
    else delete target[key];
  });
}

function rememberCollabBase(revision = syncedRevision, annotationUpdatedAt = syncedAnnotationAt) {
  collabBase = { schedule: cloneData(schedule), preferences: cloneData(preferences), manualPreferences: cloneData(manualPreferences), cellOrders: cloneData(cellOrders) };
  syncedRevision = Number(revision || 0);
  syncedAnnotationAt = annotationUpdatedAt || "";
}

function renderPresence(editors) {
  const names = document.querySelector("#presence-names");
  if (!names) return;
  const accounts = [...new Set((editors || []).map((item) => item.account).filter(Boolean))];
  names.textContent = accounts.length ? accounts.join("、") : "—";
}

function rebaseOntoRemote(remoteSchedule, remotePreferences, remoteManualPreferences = manualPreferences, remoteCellOrders = {}) {
  const scheduleDiff = changedScheduleCells(collabBase.schedule, schedule);
  const preferenceDiff = changedPreferenceEntries(collabBase.preferences, preferences);
  const manualDiff = changedPreferenceEntries(collabBase.manualPreferences, manualPreferences);
  const orderDiff = changedPreferenceEntries(collabBase.cellOrders, cellOrders);
  schedule = cloneData(remoteSchedule || {});
  applyScheduleCellDiff(schedule, scheduleDiff);
  normalizeNightRosters();
  preferences = cloneData(remotePreferences || {});
  applyPreferenceDiff(preferences, preferenceDiff);
  manualPreferences = cloneData(remoteManualPreferences || {});
  applyPreferenceDiff(manualPreferences, manualDiff);
  cellOrders = cloneData(remoteCellOrders || {});
  applyPreferenceDiff(cellOrders, orderDiff);
  annotationsByPeriod.set(currentPeriodKey, cloneData(preferences));
  manualAnnotationsByPeriod.set(currentPeriodKey, cloneData(manualPreferences));
  collabBase = {
    schedule: cloneData(remoteSchedule || {}),
    preferences: cloneData(remotePreferences || {}),
    manualPreferences: cloneData(remoteManualPreferences || {}),
    cellOrders: cloneData(remoteCellOrders || {}),
  };
  return scheduleDiff.size > 0 || preferenceDiff.size > 0 || manualDiff.size > 0 || orderDiff.size > 0;
}

function ensureScheduleDay(dateKey) {
  if (!schedule[dateKey]) schedule[dateKey] = {};
}

function addPersonToColumn(dateKey, columnId, person) {
  ensureScheduleDay(dateKey);
  const list = schedule[dateKey][columnId] || (schedule[dateKey][columnId] = []);
  if (!list.includes(person)) list.push(person);
  if (hasDepartmentNight([columnId])) schedule[dateKey][columnId] = sortNightRoster(list);
  return true;
}

function removePersonFromColumns(dateKey, person, predicate) {
  const day = schedule[dateKey];
  if (!day) return false;
  let changed = false;
  for (const columnId of Object.keys(day)) {
    if (!predicate(columnId)) continue;
    const next = (day[columnId] || []).filter((name) => name !== person);
    if (next.length !== (day[columnId] || []).length) changed = true;
    if (next.length) day[columnId] = next;
    else delete day[columnId];
  }
  return changed;
}

function applyManualScheduleAssignment(person, dateKey, mode) {
  if (!manualAssignModes.has(mode)) return { changed: false, added: false };
  const column = manualColumnFor(person, mode, dateKey);
  if (!column) return { changed: false, added: false };
  const family = modalityOfColumn(column);
  const alreadyThere = shiftsFor(person, dateKey).some((shift) => modalityOfColumn(shift) === family);
  const markedAs = parsePreference(preferences[`${person}::${dateKey}`] || "").content === "outpatient-follow"
    ? "outpatient-follow" : "outpatient";
  const sharesOutpatientColumn = mode === "outpatient" || mode === "outpatient-follow";
  if (alreadyThere && sharesOutpatientColumn) {
    if (markedAs === mode) {
      return {
        changed: removePersonFromColumns(dateKey, person, (columnId) => columnId === column),
        added: false,
      };
    }
    return { changed: false, added: true };
  }
  if (alreadyThere) {
    return {
      changed: removePersonFromColumns(dateKey, person, (columnId) => modalityOfColumn(columnId) === family),
      added: false,
    };
  }
  const replaced = removePersonFromColumns(
    dateKey,
    person,
    (columnId) => modalityOfColumn(columnId) === mode && columnId !== column,
  );
  addPersonToColumn(dateKey, column, person);
  return { changed: true, added: true, replaced };
}

function preferenceForTableToggle(raw, mode, added) {
  const parsed = parsePreference(raw);
  if (mode === "night") {
    return serializePreference({
      content: parsed.content,
      tone: added ? "night" : (parsed.tone === "night" ? undefined : parsed.tone),
    });
  }
  if (!added) {
    return serializePreference({
      content: parsed.content === mode ? undefined : parsed.content,
      tone: parsed.tone,
    });
  }
  if (mode === "annual-leave" || mode === "expansion" || mode === "rest" || mode === "no-night" || mode === "outpatient-night" || mode === "outpatient-follow") return mode;
  return serializePreference({ content: mode, tone: parsed.tone });
}

function queueSilentScheduleSave(notice = "正在同步当前版本…") {
  if (!canEdit) return Promise.resolve();
  const revision = ++scheduleSaveRevision;
  annotationStatus = notice;
  tableStatus = notice;
  updateAnnotationToolbar();
  const filterState = document.querySelector("#table-filter-state");
  if (filterState) filterState.textContent = tableStatus;
  window.clearTimeout(scheduleSaveTimer);
  scheduleSaveTimer = window.setTimeout(() => {
    scheduleSaveTimer = 0;
    scheduleSaveQueue = scheduleSaveQueue.catch(() => {}).then(async () => {
      if (revision !== scheduleSaveRevision) return;
      if (!globalThis.ScheduleApi) throw new Error("排班云端接口未加载");
      scheduleSaving = true;
      await ScheduleApi.ensureAccess();
      const created = await publishLocalSchedule();
      if (created) {
        if (revision === scheduleSaveRevision) {
          const done = `已更新${currentVersion.label}`;
          annotationStatus = done;
          tableStatus = done;
          heatmapSwapStatus = done;
          updateAnnotationToolbar();
          updateTableStatus();
          updateHeatmapSwapStatus();
        }
        return;
      }
      if (!currentVersion?.cloud || !currentVersion?.id) {
        throw new Error("当前没有可更新的云端版本");
      }
      const versionNumber = currentVersion.versionNumber || versionNumberOf(currentVersion);
      const label = currentVersion.label?.replace(/（云端）$/, "") || `第${versionNumber}版`;
      let cloudVersion = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const payload = currentPayload(versionNumber, label);
        payload.status = "云端保存";
        try {
          const cloudResult = await ScheduleApi.updateVersion(currentVersion.id, payload, syncedRevision);
          cloudVersion = cloudResult.version;
          break;
        } catch (error) {
          if (error.status !== 409 || !error.version?.payload || attempt === 2) throw error;
          syncedRevision = Number(error.version.revision || syncedRevision);
          rebaseOntoRemote(migrateEastColumns(scheduleWithinPeriod(error.version.payload.schedule, currentPeriodKey), error.version.payload.campuses), error.version.payload.preferences, undefined, error.version.payload.cellOrders);
          renderTable();
          renderHeatmap();
          queueLiveChartsRefresh();
        }
      }
      const cloudPayload = cloudVersion.payload || currentPayload(versionNumber, label);
      const meta = makeCloudMeta(cloudVersion, cloudPayload);
      versions = versions.map((item) => (item.id === meta.id ? meta : item));
      if (!versions.some((item) => item.id === meta.id)) versions = [meta, ...versions];
      currentVersion = meta;
      currentPeriodKey = cloudPayload.periodKey || currentPeriodKey;
      syncedRevision = Number(cloudVersion.revision || syncedRevision);
      collabBase = {
        schedule: scheduleWithinPeriod(cloudPayload.schedule, currentPeriodKey),
        preferences: cloneData(cloudPayload.preferences || {}),
        manualPreferences: cloneData(manualPreferences),
        cellOrders: cloneData(cloudPayload.cellOrders || {}),
      };
      if (revision === scheduleSaveRevision) {
        const done = `已更新${cloudVersion.label}`;
        annotationStatus = done;
        tableStatus = done;
        heatmapSwapStatus = done;
        updateAnnotationToolbar();
        updateTableStatus();
        updateHeatmapSwapStatus();
      }
    }).catch((error) => {
      if (revision === scheduleSaveRevision) {
        const fail = `同步失败：${error.message || "请稍后重试"}`;
        annotationStatus = fail;
        tableStatus = fail;
        updateAnnotationToolbar();
        updateTableStatus();
      }
    }).finally(() => {
      if (revision === scheduleSaveRevision) scheduleSaving = false;
    });
  }, 300);
  return scheduleSaveQueue;
}



function serializePreference({ content, tone }) {
  return [content, tone].filter(Boolean).join("+");
}

function nextPreference(raw, action, added) {
  if (action === "cancel") return "";
  const parsed = parsePreference(raw);
  const isTone = action === "day" || action === "night";
  const field = isTone ? "tone" : "content";
  if (!added) {
    if (parsed[field] === action) delete parsed[field];
    return serializePreference(parsed);
  }
  if (["annual-leave", "rest", "expansion"].includes(action)) return action;
  const result = {
    content: ["annual-leave", "rest", "expansion"].includes(parsed.content)
      ? undefined
      : parsed.content,
    tone: parsed.tone,
  };
  if (isTone) {
    result.tone = action;
    if (action === "night" && result.content === "no-night") result.content = undefined;
  } else {
    result.content = action;
    if (action === "no-night" && result.tone === "night") result.tone = undefined;
  }
  return serializePreference(result);
}

function describePreference(raw) {
  const parsed = parsePreference(raw);
  if (parsed.content === "outpatient" && parsed.tone === "night") return "门诊白班＋门诊夜班";
  const labels = [];
  if (parsed.content) labels.push(annotationLabels[parsed.content] || parsed.content);
  if (parsed.tone) labels.push(annotationLabels[parsed.tone] || parsed.tone);
  return labels.join("+");
}

function annotationKeyFor(periodKey) {
  return `period:${periodKey}`.replace(/[^A-Za-z0-9._:-]/g, "-").slice(0, 100);
}

function annotationVersionKey() {
  return annotationKeyFor(currentPeriodKey);
}

function manualAnnotationVersionKey(periodKey = currentPeriodKey) {
  return `manual:${annotationKeyFor(periodKey)}`;
}

function legacyManualPreferences(values, fixedMarks = {}) {
  const retained = new Set(['rest', 'no-night', 'annual-leave', 'expansion', 'management', 'outpatient', 'outpatient-night', 'outpatient-follow']);
  return Object.fromEntries(Object.entries(values || {}).flatMap(([key, value]) => {
    if (value && value === fixedMarks[key]) return [[key, value]];
    const parsed = parsePreference(value);
    return retained.has(parsed.content) ? [[key, serializePreference({ content: parsed.content })]] : [];
  }));
}

async function fetchManualPreferences(periodKey, legacy, refresh = false, primedResponse) {
  if (!refresh && !manualAnnotationSourceErrors.has(periodKey) && manualAnnotationsByPeriod.has(periodKey)) return cloneData(manualAnnotationsByPeriod.get(periodKey));
  try {
    const result = await primedResponse || await ScheduleApi.getAnnotations(manualAnnotationVersionKey(periodKey));
    manualAnnotationSourceErrors.delete(periodKey);
    if (result.found) return cloneData(result.annotations?.preferences || {});
  } catch {
    manualAnnotationSourceErrors.add(periodKey);
    if (manualAnnotationsByPeriod.has(periodKey)) return cloneData(manualAnnotationsByPeriod.get(periodKey));
  }
  const legacyValues = await legacy;
  const dates = new Set(Object.keys(legacyValues || {}).map(key => key.split("::")[1]).filter(Boolean));
  return legacyManualPreferences(legacyValues, fixedAnnotationsForDates(dates));
}

function setManualPreference(key, value) {
  if (value) manualPreferences[key] = value;
  else delete manualPreferences[key];
}

function manualPreferenceForCell(person, dateKey) {
  const parsed = parsePreference(manualPreferences[`${person}::${dateKey}`] || '');
  if (parsed.content === 'management' && !(schedule[dateKey]?.management || []).includes(person)) parsed.content = undefined;
  return serializePreference(parsed);
}

function moveManualManagementAnnotation(source, targetDateKey, targetColumnId) {
  if (source.columnId !== 'management' || source.dateKey === targetDateKey && targetColumnId === 'management') return;
  const sourceKey = `${source.person}::${source.dateKey}`;
  if (parsePreference(manualPreferences[sourceKey] || '').content !== 'management') return;
  setManualPreference(sourceKey, preferenceForTableToggle(manualPreferences[sourceKey], 'management', false));
  if (targetColumnId === 'management') {
    const targetKey = `${source.person}::${targetDateKey}`;
    // 手动拖入管理班不覆盖目标日已有的共享标注。
    if (parsePreference(manualPreferences[targetKey] || '').content) return;
    setManualPreference(targetKey, preferenceForTableToggle(manualPreferences[targetKey] || '', 'management', true));
  }
}

function manualTooltipHTML(custom) {
  if (!custom || annotationMode) return false;
  const escape = value => String(value || '').replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[character]));
  const annotation = custom.plannedAnnotation
    ? `<br>规则标注：${escape(custom.plannedAnnotation)}`
    : custom.manualAnnotation ? `<br>标注：${escape(custom.manualAnnotation)}` : '';
  const issues = (custom.issues || []).map(issue => `<div class="heatmap-tip-issue is-${issue.level}">${escape(issue.text)}</div>`).join('');
  return `<b>${escape(custom.personLabel)}</b><br>${escape(custom.dateLabel)}<br>${escape(custom.actualShifts || '无排班')}${annotation}${issues ? `<div class="heatmap-tip-issues">${issues}</div>` : ''}`;
}

// 优先使用手动的休息约束。其他班次的颜色由实际排班决定。
function heatmapPreferenceForCell(stored, manual) {
  const manualContent = parsePreference(manual).content;
  if (["rest", "no-night", "annual-leave"].includes(manualContent)) return manual;
  const storedContent = parsePreference(stored).content;
  if (manualContent && ["rest", "no-night", "annual-leave"].includes(storedContent)) return "";
  return stored;
}

function updateAnnotationToolbar() {
  document.querySelectorAll("#annotation-buttons [data-annotation]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.annotation === annotationMode);
    button.setAttribute("aria-pressed", String(button.dataset.annotation === annotationMode));
    button.disabled = !canEdit || manualAnnotationSourceErrors.has(currentPeriodKey);
  });
  document.body.classList.toggle("is-annotating", Boolean(annotationMode));
  if (annotationMode && heatmapChart?.tooltip) heatmapChart.tooltip.hide();
  const status = document.querySelector("#annotation-status");
  if (status) status.textContent = annotationStatus;
}

function queueAnnotationSave() {
  if (!canEdit) return Promise.resolve();
  const revision = ++annotationSaveRevision;
  const versionKey = annotationVersionKey();
  const periodKey = currentPeriodKey;
  annotationsByPeriod.set(periodKey, cloneData(preferences));
  manualAnnotationsByPeriod.set(periodKey, cloneData(manualPreferences));
  annotationSyncing = true;
  annotationStatus = "正在保存标注到云端…";
  updateAnnotationToolbar();
  window.clearTimeout(annotationSaveTimer);
  annotationSaveTimer = window.setTimeout(() => {
    annotationSaveTimer = 0;
    annotationSaveQueue = annotationSaveQueue.catch(() => {}).then(async () => {
      if (revision !== annotationSaveRevision) return;
      if (!globalThis.ScheduleApi) throw new Error("排班云端接口未加载");
      const snapshot = cloneData(annotationsByPeriod.get(periodKey) || preferences);
      const manualSnapshot = cloneData(manualAnnotationsByPeriod.get(periodKey) || manualPreferences);
      const tasks = [ScheduleApi.saveAnnotations(versionKey, periodKey, snapshot)];
      if (!manualAnnotationSourceErrors.has(periodKey)) {
        tasks.push(ScheduleApi.saveAnnotations(manualAnnotationVersionKey(periodKey), periodKey, manualSnapshot));
      }
      const [marksResult] = await Promise.all(tasks);
      if (marksResult?.annotations?.updatedAt && currentPeriodKey === periodKey) {
        syncedAnnotationAt = marksResult.annotations.updatedAt;
      }
      if (collabBase && currentPeriodKey === periodKey) {
        collabBase.preferences = cloneData(snapshot);
        collabBase.manualPreferences = cloneData(manualSnapshot);
      }
      if (revision === annotationSaveRevision) {
        annotationStatus = `云端已保存 · ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;
        updateAnnotationToolbar();
      }
    }).catch((error) => {
      if (revision === annotationSaveRevision) {
        annotationStatus = `云端保存失败：${error.message || "请稍后重试"}`;
        updateAnnotationToolbar();
      }
    }).finally(() => {
      if (revision === annotationSaveRevision) annotationSyncing = false;
    });
  }, 220);
  return annotationSaveQueue;
}

function applyHeatmapAnnotation(person, dateKey) {
  if (!isStaffActive(person, dateKey)) return;
  const closure = closureLabel(dateKey);
  const key = `${person}::${dateKey}`;
  const mode = annotationMode;
  const before = preferences[key] || "";
  const undoSnapshot = captureScheduleSnapshot();
  heatmapSwapSource = null;
  if (mode === "blank") {
    const changed = closure ? false : removePersonFromColumns(dateKey, person, () => true);
    const issue = changed ? staffRuleIssue(schedule[dateKey], dateKey) : "";
    if (issue) {
      schedule[dateKey] = undoSnapshot.schedule[dateKey];
      annotationStatus = issue;
      updateAnnotationToolbar();
      return;
    }
    if (before) delete preferences[key];
    const hadManual = Boolean(manualPreferences[key]);
    delete manualPreferences[key];
    if (!changed && !before && !hadManual) {
      updateAnnotationToolbar();
      return;
    }
    heatmapSwapStatus = `${person} ${dateLabel(dateKey).day}已恢复空白`;
    annotationStatus = closure ? `${heatmapSwapStatus}（${closure}，仅云标注不排班）` : "正在自动同步…";
    renderTable([dateKey]);
    renderHeatmap();
    queueLiveChartsRefresh();
    commitUndo(undoSnapshot);
    queueAnnotationSave();
    if (changed) queueSilentScheduleSave();
    else updateAnnotationToolbar();
    return;
  }
  if (!closure && manualAssignModes.has(mode)) {
    const manualBefore = manualPreferences[key] || "";
    const existingManual = parsePreference(manualBefore);
    const clinicPlan = (mode === "outpatient" || mode === "outpatient-night")
      && (manualBefore || before) === "outpatient+night"
      && fixedAnnotationsForDates([dateKey])[key] === "outpatient+night";
    const alreadyManual = clinicPlan || (mode === "night" ? existingManual.tone === "night" : existingManual.content === mode);
    const existingColumn = manualColumnFor(person, mode, dateKey);
    const alreadyScheduled = existingColumn && shiftsFor(person, dateKey).some(shift => modalityOfColumn(shift) === modalityOfColumn(existingColumn));
    const result = alreadyScheduled && !alreadyManual
      ? { changed: false, added: true }
      : applyManualScheduleAssignment(person, dateKey, mode);
    const issue = staffRuleIssue(schedule[dateKey], dateKey);
    if (issue) {
      schedule[dateKey] = undoSnapshot.schedule[dateKey];
      annotationStatus = issue;
      updateAnnotationToolbar();
      return;
    }
    if (result.changed) applyUltrasoundAllocation();
    if (!result.changed && !existingColumn) {
      heatmapSwapStatus = `${person}没有对应的“${annotationLabels[mode]}”岗位`;
      annotationStatus = heatmapSwapStatus;
      updateAnnotationToolbar();
      return;
    }
    if (clinicPlan) {
      // 手动排入或撤下一个门诊班，不改变仍待落实的固定白加夜要求。
      preferences[key] = "outpatient+night";
      setManualPreference(key, "outpatient+night");
    } else {
      const value = preferenceForTableToggle(before, mode, result.added);
      if (value) preferences[key] = value;
      else delete preferences[key];
      setManualPreference(key, preferenceForTableToggle(manualBefore, mode, result.added));
      syncHeatmapPreference(person, dateKey);
    }
    const actionLabel = result.added ? "已排入" : "已撤销";
    heatmapSwapStatus = `${person} ${dateLabel(dateKey).day}${actionLabel}“${annotationLabels[mode]}”`;
    annotationStatus = `${heatmapSwapStatus}，正在自动同步…`;
    renderTable([dateKey]);
    renderHeatmap();
    queueLiveChartsRefresh();
    commitUndo(undoSnapshot);
    queueAnnotationSave();
    if (result.changed) queueSilentScheduleSave();
    else updateAnnotationToolbar();
    return;
  }
  const manualBefore = manualPreferences[key] || "";
  const displayedBefore = heatmapPreferenceForCell(before, manualBefore);
  const selected = parsePreference(manualBefore || displayedBefore);
  const removed = mode === "cancel" || ((mode === "day" || mode === "night") ? selected.tone : selected.content) === mode;
  const value = nextPreference(displayedBefore, mode, !removed);
  if (value) preferences[key] = value;
  else delete preferences[key];
  setManualPreference(key, nextPreference(manualBefore, mode, !removed));
  heatmapSwapStatus = mode === "cancel"
    ? `${person} ${dateLabel(dateKey).day}已取消全部指定`
    : `${person} ${dateLabel(dateKey).day}${removed ? "已取消" : "已指定"}“${annotationLabels[mode]}”`;
  annotationStatus = closure ? `${heatmapSwapStatus}（${closure}，仅云标注不排班）` : heatmapSwapStatus;
  renderTable([dateKey]);
  renderHeatmap();
  queueLiveChartsRefresh();
  commitUndo(undoSnapshot);
  queueAnnotationSave();
  updateAnnotationToolbar();
}

async function handleHeatmapAnnotationClick(person, dateKey) {
  try {
    if (!canEdit) {
      if (!globalThis.ScheduleApi) throw new Error("排班云端接口未加载");
      if (!(await enterEditorMode())) {
        annotationStatus = "游客账号仅可查看排班";
        updateAnnotationToolbar();
        return;
      }
    }
    applyHeatmapAnnotation(person, dateKey);
  } catch (error) {
    annotationStatus = error.message === "已取消设备配对"
      ? "已取消标注"
      : `无法指定：${error.message || "登录失败"}`;
    updateAnnotationToolbar();
  }
}

const swapCategoryLabels = { xray: "X线报告", ct: "CT/MRI", us: "超声", outpatient: "门诊白班", night: "夜班" };
const shiftLabelById = Object.fromEntries(columns);

function dominantModality(shifts) {
  if (shifts.some((shift) => shift.startsWith("xray-"))) return "xray";
  if (shifts.some((shift) => shift.startsWith("ct-"))) return "ct";
  if (shifts.some((shift) => shift.startsWith("us-"))) return "us";
  return null;
}

function hasNightShift(person, dateKey) {
  return hasDepartmentNight(shiftsFor(person, dateKey));
}

function swapCategoryFor(person, dateKey) {
  if (heatmapSwapMode === "night") {
    return nightShiftIdsFor(person, dateKey).length === 1 ? "night" : null;
  }
  const shifts = whiteShiftIdsFor(person, dateKey);
  if (shifts.length === 1) {
    return shifts[0] === "outpatient" ? "outpatient" : dominantModality(shifts);
  }
  return null;
}

function shiftIdsForSwapCategory(person, dateKey, category) {
  if (category === "night") return nightShiftIdsFor(person, dateKey);
  return whiteShiftIdsFor(person, dateKey).filter((shiftId) => modalityOfColumn(shiftId) === category);
}

function isExclusiveRestPreference(content) {
  return ["annual-leave", "rest", "expansion", "management"].includes(content);
}

function canReceiveSwapDay(person, dateKey, incomingWhite, outgoingWhite) {
  if (closureLabel(dateKey)) return false;
  const { content } = parsePreference(preferences[`${person}::${dateKey}`]);
  const requiresOutpatient = content === "outpatient" && outgoingWhite !== "outpatient";
  return whiteShiftIdsFor(person, dateKey).every((shiftId) => shiftId === outgoingWhite)
    && !isExclusiveRestPreference(content)
    && (!requiresOutpatient || incomingWhite === "outpatient");
}

function canReceiveNight(person, dateKey, incomingNight, outgoingNight) {
  if (latestRoster?.staffRules?.[person]?.night === 0) return false;
  if (closureLabel(dateKey)) return false;
  if (isRules2027Period() && groupByPerson.get(person) !== "高级医师") return false;
  const { content } = parsePreference(preferences[`${person}::${dateKey}`]);
  const hasMatchingWhite = whiteShiftIdsFor(person, dateKey).some((shiftId) => (
    incomingNight === "outpatient-night"
      ? shiftId === "outpatient"
      : ["xray", "ct", "us"].includes(modalityOfColumn(shiftId))
  ));
  return hasMatchingWhite
    && nightShiftIdsFor(person, dateKey).every((shiftId) => shiftId === outgoingNight)
    && !isExclusiveRestPreference(content)
    && content !== "no-night";
}

function crossModalitySwapGroup(person) {
  const group = groupByPerson.get(person);
  if (["高级医师", "中级医师", "三年级"].includes(group)) return "三年级及中高级医师";
  if (group === "二年级" || group === "新助理") return group;
  if (group === "老助理") return "非新助理";
  return "";
}

function isHeatmapSwapCandidate(person, dateKey, category) {
  if (!isAuthenticated || !heatmapSwapSource || !category) return false;
  const source = heatmapSwapSource;
  if (person === source.person) return false;
  const sameDate = dateKey === source.dateKey;
  const sameGroup = groupByPerson.get(person) === source.group;
  const sourceSwapGroup = crossModalitySwapGroup(source.person);
  const crossModalityAllowed = Boolean(sourceSwapGroup)
    && sourceSwapGroup === crossModalitySwapGroup(person);
  if (!sameGroup && !crossModalityAllowed) return false;
  if (source.category === "night") {
    const sourceNights = nightShiftIdsFor(source.person, source.dateKey);
    const targetNights = nightShiftIdsFor(person, dateKey);
    const [sourceNight] = sourceNights;
    const [targetNight] = targetNights;
    return sameGroup
      && sourceNights.length === 1 && targetNights.length === 1
      && (!sameDate || sourceNight !== targetNight)
      && canReceiveNight(person, source.dateKey, sourceNight, sameDate ? targetNight : undefined)
      && canReceiveNight(source.person, dateKey, targetNight, sameDate ? sourceNight : undefined);
  }
  const crossesOutpatient = (source.category === "outpatient") !== (category === "outpatient");
  if (category === "night" || (sameDate && !crossesOutpatient)) return false;
  const sourceShiftIds = shiftIdsForSwapCategory(source.person, source.dateKey, source.category);
  const targetShiftIds = shiftIdsForSwapCategory(person, dateKey, category);
  const [sourceWhite] = sourceShiftIds;
  const [targetWhite] = targetShiftIds;
  return sourceShiftIds.length === 1 && targetShiftIds.length === 1
    && whiteShiftIdsFor(source.person, source.dateKey).length === 1
    && whiteShiftIdsFor(person, dateKey).length === 1
    && (crossModalityAllowed || crossesOutpatient || sourceWhite === targetWhite
      || (sourceWhite.startsWith("us-room-") && targetWhite.startsWith("us-room-")))
    && canReceiveSwapDay(person, source.dateKey, sourceWhite, sameDate ? targetWhite : undefined)
    && canReceiveSwapDay(source.person, dateKey, targetWhite, sameDate ? sourceWhite : undefined)
    && swapKeepsSupervision(source, { person, dateKey }, sourceShiftIds, targetShiftIds);
}

function swapKeepsSupervision(source, target, sourceShiftIds, targetShiftIds) {
  if (!ultrasoundSupervisionEnabled && !latestRoster?.staffRules) return true;
  return [...new Set([source.dateKey, target.dateKey])].every((dateKey) => {
    const day = cloneData(schedule[dateKey] || {});
    if (dateKey === source.dateKey) sourceShiftIds.forEach((shiftId) => {
      day[shiftId] = day[shiftId].map((name) => name === source.person ? target.person : name);
    });
    if (dateKey === target.dateKey) targetShiftIds.forEach((shiftId) => {
      day[shiftId] = day[shiftId].map((name) => name === target.person ? source.person : name);
    });
    return !staffRuleIssue(day, dateKey) && (!ultrasoundSupervisionEnabled || supervisionLayoutValid(day));
  });
}

function updateHeatmapSwapStatus() {
  document.querySelectorAll("[data-swap-mode]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.swapMode === heatmapSwapMode));
    button.disabled = !isAuthenticated;
  });
  const status = document.querySelector("#heatmap-swap-status");
  if (!status) return;
  status.textContent = isAuthenticated && !canEdit && heatmapSwapSource ? `只读预览 · ${heatmapSwapStatus}` : heatmapSwapStatus;
  status.classList.toggle("is-active", Boolean(heatmapSwapSource));
}

function setHeatmapSwapMode(mode) {
  if (mode !== "white" && mode !== "night") return;
  heatmapSwapMode = mode;
  heatmapSwapSource = null;
  heatmapSwapStatus = "";
  annotationMode = "";
  updateAnnotationToolbar();
  renderHeatmap();
}

function clearHeatmapSwapSelection() {
  if (!heatmapSwapSource && !heatmapSwapStatus) return;
  const hadSource = Boolean(heatmapSwapSource);
  heatmapSwapSource = null;
  heatmapSwapStatus = "";
  if (hadSource) renderHeatmap();
  else updateHeatmapSwapStatus();
}

function swapHeatmapAssignments(target) {
  const source = heatmapSwapSource;
  if (!canEdit || !source || !isHeatmapSwapCandidate(target.person, target.dateKey, target.category)) return;
  const undoSnapshot = captureScheduleSnapshot();
  const sourceShiftIds = shiftIdsForSwapCategory(source.person, source.dateKey, source.category);
  const targetCategory = source.category === "night" ? "night" : target.category;
  const targetShiftIds = shiftIdsForSwapCategory(target.person, target.dateKey, targetCategory);
  const affectedSlots = new Map();
  sourceShiftIds.forEach((shiftId) => affectedSlots.set(`${source.dateKey}::${shiftId}`, { dateKey: source.dateKey, shiftId }));
  targetShiftIds.forEach((shiftId) => affectedSlots.set(`${target.dateKey}::${shiftId}`, { dateKey: target.dateKey, shiftId }));
  affectedSlots.forEach(({ dateKey, shiftId }) => {
    const isSourceSlot = dateKey === source.dateKey && sourceShiftIds.includes(shiftId);
    const isTargetSlot = dateKey === target.dateKey && targetShiftIds.includes(shiftId);
    schedule[dateKey][shiftId] = [...new Set((schedule[dateKey][shiftId] || []).map((person) => {
      if (isSourceSlot && person === source.person) return target.person;
      if (isTargetSlot && person === target.person) return source.person;
      return person;
    }))];
  });
  if (source.category === "night") normalizeNightRosters();
  for (const person of new Set([source.person, target.person])) {
    for (const dateKey of new Set([source.dateKey, target.dateKey])) {
      syncHeatmapPreference(person, dateKey);
    }
  }

  const sourceRestWasUnmet = parsePreference(preferences[`${source.person}::${source.dateKey}`]).content === "rest";
  const describeShifts = (shiftIds) => shiftIds.map((shiftId) => shiftLabelById[shiftId] || shiftId).join("、");
  const sourceShiftLabel = describeShifts(sourceShiftIds);
  const targetShiftLabel = describeShifts(targetShiftIds);
  const swapSummary = source.category === "night"
    ? `${source.person}与${target.person}的夜班已互换，白班留在原日期`
    : sourceShiftLabel === targetShiftLabel
      ? `${source.person}与${target.person}的同种${swapCategoryLabels[source.category]}已互换`
      : `${source.person}的${sourceShiftLabel}与${target.person}的${targetShiftLabel}已互换`;
  const keptNightNote = source.category === "night" ? "" : "，夜班保留原位置";
  const restNote = sourceRestWasUnmet ? `，${source.person}的指定休息已满足` : "";
  heatmapSwapStatus = `${swapSummary}${keptNightNote}${restNote}；正在自动同步…`;
  tableStatus = heatmapSwapStatus;
  heatmapSwapSource = null;
  renderTable([source.dateKey, target.dateKey]);
  renderHeatmap();
  queueLiveChartsRefresh();
  commitUndo(undoSnapshot);
  queueSilentScheduleSave("换班已完成，正在自动同步…");
  queueAnnotationSave();
}

function handleHeatmapSwapClick(custom) {
  if (!isAuthenticated) return;
  if (!custom?.swappable) {
    clearHeatmapSwapSelection();
    return;
  }
  if (!heatmapSwapSource) {
    heatmapSwapSource = {
      person: custom.person,
      dateKey: custom.dateKey,
      category: custom.category,
      group: groupByPerson.get(custom.person),
    };
    heatmapSwapStatus = "点击蓝框换班";
    renderHeatmap();
    return;
  }
  if (custom.person === heatmapSwapSource.person && custom.dateKey === heatmapSwapSource.dateKey) {
    clearHeatmapSwapSelection();
    return;
  }
  if (isHeatmapSwapCandidate(custom.person, custom.dateKey, custom.category)) {
    if (canEdit) swapHeatmapAssignments(custom);
    else {
      heatmapSwapStatus = `${custom.person} ${custom.dateLabel}符合换班条件`;
      renderHeatmap();
    }
    return;
  }
  clearHeatmapSwapSelection();
}

const streakNeutralShifts = ["annual-leave", "expansion"];
let boundaryStaffByDate = {};
let boundaryNeutralByDate = {};
let boundaryNightByDate = {};

// 跨周期衔接取上一周期最新云端版本的最后7天。
async function loadPeriodBoundary(periodKey) {
  if (boundaryByPeriod.has(periodKey)) return boundaryByPeriod.get(periodKey);
  const start = String(periodKey || "").split("_")[0];
  const boundary = { staff: {}, neutral: {}, night: {} };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return boundary;
  const previousEnd = dateKeyPlusDay(start, -1);
  const previousMeta = versions
    .filter((item) => String(item.periodKey || "").endsWith(`_${previousEnd}`))
    .sort((left, right) => versionNumberOf(right) - versionNumberOf(left))[0];
  if (previousMeta) {
    try {
      if (!previousMeta.payload && previousMeta.cloud && globalThis.ScheduleApi) {
        await fetchVersionPayload(previousMeta);
      }
      for (let offset = 7; offset >= 1; offset -= 1) {
        const dateKey = dateKeyPlusDay(start, -offset);
        const day = previousMeta.payload?.schedule?.[dateKey];
        if (!day) continue;
        boundary.night[dateKey] = [...(day.night || []), ...(day["night-east"] || [])];
        boundary.staff[dateKey] = [...new Set(Object.entries(day)
          .filter(([shiftId]) => !["rest", "no-night", ...streakNeutralShifts].includes(shiftId))
          .flatMap(([, names]) => names || []))];
        boundary.neutral[dateKey] = [...new Set(streakNeutralShifts.flatMap((shiftId) => day[shiftId] || []))];
      }
      boundaryByPeriod.set(periodKey, boundary);
    } catch {
      // 读取失败时只按当前周期计算连续上班。
    }
  } else {
    boundaryByPeriod.set(periodKey, boundary);
  }
  return boundary;
}

// 年假、拓展既不计入连续上班，也不打断连续计数。
function streakDayKind(person, dateKey) {
  if (!schedule[dateKey] && boundaryStaffByDate[dateKey]) {
    if (boundaryStaffByDate[dateKey].includes(person)) return "work";
    return (boundaryNeutralByDate[dateKey] || []).includes(person) ? "neutral" : "off";
  }
  const shifts = shiftsFor(person, dateKey);
  if (shifts.some((shift) => !streakNeutralShifts.includes(shift))) return "work";
  return shifts.length ? "neutral" : "off";
}

function getStreakSeverityByCell(currentDates) {
  const allDates = [...new Set([...Object.keys(boundaryStaffByDate), ...currentDates])].sort();
  const currentDateSet = new Set(currentDates);
  const severity = new Map();
  people.forEach((person) => {
    let run = [];
    const flushRun = () => {
      if (run.length >= 6) {
        const level = run.length > 6 ? "streak-over" : "streak-six";
        run.filter((dateKey) => currentDateSet.has(dateKey))
          .forEach((dateKey) => severity.set(`${person}::${dateKey}`, { level, length: run.length }));
      }
      run = [];
    };
    allDates.forEach((dateKey, index) => {
      const previousDateKey = allDates[index - 1];
      const hasDateGap = previousDateKey
        && (new Date(`${dateKey}T00:00:00`) - new Date(`${previousDateKey}T00:00:00`)) !== 86400000;
      if (hasDateGap) flushRun();
      const kind = streakDayKind(person, dateKey);
      if (kind === "work") run.push(dateKey);
      else if (kind === "off") flushRun();
    });
    flushRun();
  });
  return severity;
}

function getNightStreakByCell(currentDates) {
  const streaks = new Map();
  const currentDateSet = new Set(currentDates);
  const allDates = [...new Set([...Object.keys(boundaryNightByDate), ...currentDates])].sort();
  people.forEach((person) => {
    let run = [];
    const flushRun = () => {
      if (run.length >= 3) {
        run.filter((dateKey) => currentDateSet.has(dateKey))
          .forEach((dateKey) => streaks.set(`${person}::${dateKey}`, run.length));
      }
      run = [];
    };
    allDates.forEach((dateKey, index) => {
      const previousDateKey = allDates[index - 1];
      const hasDateGap = previousDateKey
        && (new Date(`${dateKey}T00:00:00`) - new Date(`${previousDateKey}T00:00:00`)) !== 86400000;
      if (hasDateGap) flushRun();
      const onNight = schedule[dateKey] ? hasNightShift(person, dateKey) : (boundaryNightByDate[dateKey] || []).includes(person);
      if (onNight) run.push(dateKey);
      else flushRun();
    });
    flushRun();
  });
  return streaks;
}

function dateKeyPlusDay(dateKey, offsetDays) {
  const date = new Date(`${dateKey}T00:00:00`);
  date.setDate(date.getDate() + offsetDays);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

function hasWeekendNightShift(person, dateKey) {
  const shifts = shiftsFor(person, dateKey);
  return hasDepartmentNight(shifts) || shifts.includes("outpatient-night");
}

function getDoubleWeekendNightCells(currentDates) {
  const marked = new Set();
  const dateSet = new Set(currentDates);
  const saturdays = currentDates.filter((dateKey) => new Date(`${dateKey}T00:00:00`).getDay() === 6);
  people.forEach((person) => {
    saturdays.forEach((saturday) => {
      const sunday = dateKeyPlusDay(saturday, 1);
      if (!dateSet.has(sunday)) return;
      if (!shiftsFor(person, saturday).length || !shiftsFor(person, sunday).length) return;
      for (const dateKey of [saturday, sunday]) {
        if (hasWeekendNightShift(person, dateKey)) marked.add(`${person}::${dateKey}`);
      }
    });
  });
  return marked;
}

function mainHeatmapCategory(preference, shifts) {
  if (shifts.includes("outpatient") && shifts.includes("outpatient-night")) return "outpatient-double";
  const parsed = parsePreference(effectivePreference(preference, shifts));
  const modality = dominantModality(shifts)
    || (["xray", "ct", "us"].includes(parsed.content) ? parsed.content : "");
  const hasNight = hasDepartmentNight(shifts)
    || shifts.includes("outpatient-night")
    || parsed.content === "outpatient-night"
    || (parsed.content === "outpatient" && parsed.tone === "night")
    || parsed.tone === "night";
  const showsYellow = shifts.includes("annual-leave") || parsed.content === "annual-leave"
    || shifts.includes("expansion") || parsed.content === "expansion"
    || shifts.includes("outpatient") || parsed.content === "outpatient" || parsed.content === "outpatient-follow"
    || shifts.includes("outpatient-night") || parsed.content === "outpatient-night";
  if (shifts.includes("management") || parsed.content === "management") return "other";
  if (showsYellow && !modality) return "other";
  if (modality) return modality;
  if (hasNight) return "night";
  if (parsed.content === "rest") return "rest";
  return "none";
}

function heatmapLabelColor(category, hasWhiteConflict) {
  return hasWhiteConflict || category === "night" ? "#ffffff" : "#27364a";
}

function mainHeatmapMarker(person, preference, shifts, restHonored, dateKey) {
  const parsed = parsePreference(effectivePreference(preference, shifts));
  const manualNight = parsePreference(manualPreferences[`${person}::${dateKey}`] || '').tone === 'night' && (hasDepartmentNight(shifts) || !shifts.length);
  if (parsed.content === "annual-leave" || shifts.includes("annual-leave")) return "年";
  if (shifts.includes("outpatient-night") || parsed.content === "outpatient-night" || (parsed.content === "outpatient" && parsed.tone === "night" && !hasDepartmentNight(shifts))) return "门夜";
  if (parsed.content === "outpatient-follow") return "跟";
  if (parsed.content === "expansion" || shifts.includes("expansion")) return "拓";
  if (parsed.content === "management" || shifts.includes("management")) return "管";
  if (parsed.content === "outpatient" || shifts.includes("outpatient")) return "门";
  if (parsed.content === "rest") return restHonored ? "休" : "待";
  if (parsed.content === "no-night" && !shifts.length) return "白";
  if (parsed.content === "xray" || dominantModality(shifts) === "xray") return "X";
  if (parsed.content === "ct" || dominantModality(shifts) === "ct") return "CT";
  if (parsed.content === "us" || dominantModality(shifts) === "us") return "US";
  if (manualNight) return "夜";
  return "";
}

function alignHeatmapDateLabels(chart, axis) {
  const centers = new Map();
  for (const point of chart.series[0]?.points || []) {
    const shape = point.shapeArgs;
    if (shape && !centers.has(point.x)) {
      centers.set(point.x, chart.plotLeft + shape.x + shape.width / 2);
    }
  }
  axis.querySelectorAll("[data-axis-x]").forEach((label) => {
    const center = centers.get(Number(label.dataset.axisX));
    if (Number.isFinite(center)) label.style.left = `${center}px`;
  });
}

// 白班不足但本周未标普休的日子都已上班时，视为标注造成的正常少排。
function getQuotaWeekIssues(currentDates) {
  const issues = new Map();
  const is2027 = isRules2027Period();
  // 2027年起：高级医师每周4白2夜，其余5白、不排夜班；名单中的表外白班（如住院部）不显示在总表，需扣除。
  const hiddenWhite = latestRoster?.hiddenWeeklyWhite || {};
  const quotas = is2027
    ? Object.fromEntries(people.map(person => [person, {
      white: (groupByPerson.get(person) === "高级医师" ? 4 : 5) - (Number(hiddenWhite[person]) || 0),
      night: groupByPerson.get(person) === "高级医师" ? 2 : 0,
    }]))
    : weeklyQuotas;
  for (let start = 0; start < currentDates.length; start += 7) {
    const weekDates = currentDates.slice(start, start + 7).filter((dateKey) => !closureLabel(dateKey));
    if (!weekDates.length) continue;
    // 跨停排周按实统计，只提示超出，不要求凑足配额。
    const spansClosure = weekDates.length < currentDates.slice(start, start + 7).length;
    Object.entries(quotas).forEach(([person, fullQuota]) => {
      const staffRule = latestRoster?.staffRules?.[person];
      if (!isStaffActive(person, weekDates.at(-1))) return;
      if (!people.includes(person) || (!is2027 && quotaExceptionKeys.has(`${person}::${weekDates[0]}`))) return;
      const rotation = currentVersion?.payload?.seniorNightRotation && groupByPerson.get(person) === "高级医师";
      const noNightWeek = rotation && !weekDates.some(date => nightShiftIdsFor(person, date).length);
      const whiteTarget = (staffRule?.white ?? fullQuota.white) + (noNightWeek ? 1 : 0);
      const quota = { white: Math.min(whiteTarget, Math.ceil(whiteTarget * weekDates.length / 7)) };
      const nightQuota = noNightWeek ? 0 : Number.isFinite(fullQuota.night) ? fullQuota.night : null;
      let night = 0;
      const nightOnly = [];
      // 年假按排班计入配额；仅因年假超出配额不算异常。
      let white = 0;
      let worked = 0;
      let available = 0;
      // 本周有年假、普休或不夜时，夜班少于配额不提示。
      let nightLimited = false;
      weekDates.forEach((dateKey) => {
        const shifts = whiteShiftIdsFor(person, dateKey);
        if (nightShiftIdsFor(person, dateKey).length) {
          night += 1;
          if (!shifts.length) nightOnly.push(dateKey);
        }
        const key = `${person}::${dateKey}`;
        const mark = parsePreference(heatmapPreferenceForCell(preferences[key], manualPreferences[key])).content;
        const hasWork = shifts.some((shift) => shift !== "annual-leave");
        const onLeave = shifts.includes("annual-leave") || mark === "annual-leave";
        const rested = mark === "rest" || Boolean(schedule[dateKey]?.rest?.includes(person));
        if (onLeave || rested || mark === "no-night") nightLimited = true;
        if (hasWork) worked += 1;
        if (hasWork || onLeave) white += 1;
        if (!rested || hasWork || onLeave) available += 1;
      });
      const restLimited = spansClosure || (white < quota.white && white >= available);
      const texts = [];
      const weeklyShots = is2027 ? staffRule?.xrayWeekly : null;
      if ((staffRule?.xrayMinimum || weeklyShots) && !spansClosure) {
        const shots = weekDates.filter(date => ["xray-shooting", "xray-shooting-east"]
          .some(role => schedule[date]?.[role]?.includes(person))).length;
        if (shots < staffRule.xrayMinimum) texts.push(`本周X线拍摄${shots}次，目标至少${staffRule.xrayMinimum}次`);
        if (weeklyShots && shots !== weeklyShots) {
          texts.push(`本周X线拍摄${shots}次，目标${weeklyShots}次`);
        }
      }
      const nightMismatch = nightQuota !== null && nightQuota > 0
        && (night > nightQuota || (night < nightQuota && !restLimited && !nightLimited));
      if (worked > quota.white || (white < quota.white && !restLimited) || nightMismatch) {
        texts.push(nightQuota === null || nightQuota === 0 ? `本周${white}白，配额${quota.white}白`
          : `本周${white}白${night}夜，配额${quota.white}白${nightQuota}夜`);
      }
      if (nightQuota === 0 && night > 0) texts.push(`副高以下不排夜班（本周${night}夜）`);
      nightOnly.forEach(dateKey => texts.push(`${dateLabel(dateKey).day}夜班当天无白班`));
      if (texts.length) weekDates.forEach((dateKey) => issues.set(`${person}::${dateKey}`, texts.join("；")));
    });
  }
  return issues;
}

function heatmapShiftsForCampus(shifts, campus = heatmapCampus) {
  return campus === "all" ? shifts : shifts.filter((shift) => {
    const shiftCampus = campusOfColumn(shift);
    // 门诊、管理和休假没有科室院区归属，两种视图均保留。
    return !shiftCampus || shiftCampus === campus;
  });
}

function setHeatmapCampus(campus) {
  if (!["all", "west", "east"].includes(campus) || campus === heatmapCampus) return;
  heatmapCampus = campus;
  heatmapSwapSource = null;
  heatmapSwapStatus = "";
  document.querySelectorAll("[data-heatmap-campus]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.heatmapCampus === campus));
  });
  renderHeatmap();
}

function renderHeatmap() {
  updateHeatmapSwapStatus();
  const currentDates = Object.keys(schedule).sort();
  const heatmapDates = currentDates;
  const streakSeverityByCell = getStreakSeverityByCell(currentDates);
  const nightStreakByCell = getNightStreakByCell(currentDates);
  const doubleWeekendNightCells = getDoubleWeekendNightCells(currentDates);
  const quotaWeekIssues = getQuotaWeekIssues(currentDates);
  const searchMatchedPeople = matchedPeopleForQuery();
  const axisCategories = heatmapDates.flatMap((dateKey, dateIndex) => (
    dateIndex > 0 && dateIndex % 7 === 0
      ? ["", String(new Date(`${dateKey}T00:00:00`).getDate())]
      : [String(new Date(`${dateKey}T00:00:00`).getDate())]
  ));
  const visiblePeople = people;
  document.querySelector("#people-count").textContent = visiblePeople.length;
  const container = document.querySelector("#heatmap");
  const scroll = document.querySelector(".heatmap-scroll");
  const availableWidth = scroll?.clientWidth
    || document.querySelector("#heatmap-view").clientWidth
    || document.querySelector(".app-shell").clientWidth;
  const chartHorizontalMargins = 70 + 13;
  const fittedCellSize = Math.floor((availableWidth - chartHorizontalMargins - 10) / Math.max(axisCategories.length, 1));
  const mobile = phoneLayout.matches;
  const heatmapCellSize = Math.max(mobile ? 36 : 14, fittedCellSize);
  const groupGap = 0.45;
  const visibleBoundaries = groups.slice(0, -1).reduce((acc, [, names]) => {
    acc.push((acc.length ? acc[acc.length - 1] : 0) + names.length);
    return acc;
  }, []);
  const yPositions = visiblePeople.map((_, personIndex) => (
    personIndex + visibleBoundaries.filter((boundary) => personIndex >= boundary).length * groupGap
  ));
  const personByY = new Map(yPositions.map((position, index) => [position, visiblePeople[index]]));
  const colors = {
    night: "rgba(15, 66, 148, 0.88)",
    other: "rgba(215, 175, 0, 0.50)",
    "outpatient-double": "rgba(215, 175, 0, 0.85)",
    previous: "rgba(100, 116, 139, 0.42)",
    rest: "rgba(0, 0, 0, 0)",
    none: "rgba(232, 238, 245, 0.92)",
    xray: "rgba(0, 144, 242, 0.62)",
    ct: "rgba(34, 160, 120, 0.55)",
    us: "rgba(220, 120, 160, 0.55)",
    conflict: "rgba(220, 38, 38, 0.78)",
  };
  // 有科室夜班的白班格用同色系深色，与仅白班区分。
  const nightShiftColors = {
    xray: "rgba(0, 86, 160, 0.92)",
    ct: "rgba(14, 104, 76, 0.92)",
    us: "rgba(162, 52, 104, 0.92)",
    other: "rgba(150, 112, 0, 0.92)",
  };
  const shiftLabels = Object.fromEntries(columns.map(([id, label]) => [id, tableColumnLabel(id, label)]));
  Object.assign(shiftLabels, { "annual-leave": "年假", expansion: "拓展", rest: "普休", "no-night": "不夜", "outpatient-night": "门诊夜班", management: "管理" });
  const overCapacityByDate = new Map(heatmapDates.map((dateKey) => [dateKey, overCapacityColumns(dateKey)]));
  const reportConflictsByDate = new Map(heatmapDates.map(dateKey => [dateKey, xrayReportConflictColumns(dateKey)]));
  const dateLabelByKey = new Map(heatmapDates.map((dateKey) => [dateKey, dateLabel(dateKey)]));
  const fixedMarks = fixedAnnotationsForDates(heatmapDates);
  const points = visiblePeople.flatMap((person, personIndex) => heatmapDates.map((dateKey, dateIndex) => {
    const x = dateIndex + Math.floor(dateIndex / 7);
    const allShifts = shiftsFor(person, dateKey);
    const shifts = heatmapShiftsForCampus(allShifts);
    const campusHidden = !isStaffActive(person, dateKey) || (allShifts.length > 0 && !shifts.length);
    const key = `${person}::${dateKey}`;
    const stored = campusHidden ? "" : preferences[key];
    const manual = campusHidden ? "" : manualPreferences[key];
    const preference = heatmapPreferenceForCell(stored, manual);
    const planned = pendingFixedAnnotation(fixedMarks[key], stored, manual, shifts);
    const effective = effectivePreference(preference, shifts);
    const parsed = parsePreference(effective);
    const restHonored = parsed.content === "rest" && shifts.length === 0;
    const category = planned?.category || mainHeatmapCategory(preference, shifts);
    const categoryForCell = swapCategoryFor(person, dateKey);
    const swapCategory = categoryForCell && shiftIdsForSwapCategory(person, dateKey, categoryForCell).some(id => shifts.includes(id))
      ? categoryForCell : null;
    const isSwapSelected = Boolean(heatmapSwapSource
      && person === heatmapSwapSource.person
      && dateKey === heatmapSwapSource.dateKey);
    const isSwapCandidate = isHeatmapSwapCandidate(person, dateKey, swapCategory);
    const streak = !campusHidden && streakSeverityByCell.get(`${person}::${dateKey}`);
    const streakSeverity = streak?.level;
    const nightStreakLength = !campusHidden && nightStreakByCell.get(key);
    const doubleWeekendNight = !campusHidden && doubleWeekendNightCells.has(key);
    const quotaWeekIssue = !campusHidden && quotaWeekIssues.get(`${person}::${dateKey}`);
    const searchMatched = searchMatchedPeople.has(person);
    const hasWhiteConflict = !campusHidden && whiteShiftIdsFor(person, dateKey).length > 1;
    const nightShiftColor = !campusHidden && (hasDepartmentNight(shifts) || (!shifts.length && parsed.tone === "night")) ? nightShiftColors[category] : "";
    const reportConflict = reportConflictsByDate.get(dateKey).some(id => shifts.includes(id));
    const overCapacityShifts = (overCapacityByDate.get(dateKey) || []).filter((columnId) => columnId === coordinationColumnId
      ? shifts.some(shift => coordinationSourceColumns.includes(shift)) : shifts.includes(columnId));
    const labels = shifts.map((shift) => shiftLabels[shift] || shift);
    const { day, weekday } = dateLabelByKey.get(dateKey);
    const issues = [
      hasWhiteConflict && { level: "danger", text: "同日多白班" },
      reportConflict && { level: "danger", text: "东、西区X线报告合计每天最多1人" },
      parsed.content === "rest" && !restHonored && { level: "danger", text: "普休未满足" },
      ...overCapacityShifts.map((columnId) => ({
        level: "danger",
        text: `${columnId === coordinationColumnId ? "超声统筹" : shiftLabels[columnId] || columnId}超过${columnId === coordinationColumnId ? coordinationCapacity(dateKey) : (isRules2027Period() ? dailyCaps2027 : assistantDailyCaps)[columnId]}人`,
      })),
      streak && {
        level: streak.level === "streak-over" ? "danger" : "warn",
        text: streak.level === "streak-over" ? `连续工作${streak.length}天，超过6天` : "连续工作6天",
      },
      nightStreakLength && { level: "danger", text: `连续夜班${nightStreakLength}天` },
      doubleWeekendNight && { level: "danger", text: "双周末夜班" },
      quotaWeekIssue && { level: "warn", text: quotaWeekIssue },
      searchMatched && { level: "warn", text: "检索匹配" },
    ].filter(Boolean);
    const pointClassName = isSwapSelected ? "heatmap-swap-selected"
      : isSwapCandidate ? "heatmap-swap-candidate"
        : [
          isAuthenticated && swapCategory ? "heatmap-swap-ready" : "",
          (category === "rest" || (parsed.content === "no-night" && !shifts.length)) ? "heatmap-clear-fill" : "",
          nightStreakLength ? "night-streak" : streakSeverity || "",
          doubleWeekendNight ? "weekend-night-border" : "",
          quotaWeekIssue && !nightStreakLength && !streakSeverity && !doubleWeekendNight ? "quota-week-border" : "",
          searchMatched && !nightStreakLength && !streakSeverity && !doubleWeekendNight && !quotaWeekIssue ? "search-match-border" : "",
        ].filter(Boolean).join(" ");
    return {
      x,
      y: yPositions[personIndex],
      value: 1,
      color: campusHidden ? colors.none : hasWhiteConflict || overCapacityShifts.length || (parsed.content === "rest" && !restHonored) ? colors.conflict
        : category === "rest" || (parsed.content === "no-night" && !shifts.length) ? "rgba(0, 0, 0, 0)"
          : nightShiftColor || colors[category],
      className: reportConflict ? `${pointClassName} xray-report-conflict` : pointClassName,
      dataLabels: { color: heatmapLabelColor(nightShiftColor ? "night" : category, hasWhiteConflict || overCapacityShifts.length > 0 || (parsed.content === "rest" && !restHonored)) },
      custom: {
        person,
        personLabel: displayReportName(person, shifts.find((shift) => shift.startsWith("us-")) || ""),
        campusHidden,
        manualAnnotation: campusHidden ? "" : describePreference(manualPreferenceForCell(person, dateKey)),
        plannedAnnotation: planned?.label || "",
        actualShifts: campusHidden ? `无${heatmapCampus === "east" ? "东区" : "西区"}排班` : labels.join("、"),
        dateKey,
        dateLabel: `${day} ${weekday}`,
        issues,
        marker: campusHidden ? "" : planned?.marker || mainHeatmapMarker(person, preference, shifts, restHonored, dateKey),
        noNight: parsed.content === "no-night",
        conflict: hasWhiteConflict,
        category: swapCategory,
        swappable: isAuthenticated && Boolean(swapCategory),
        streakSeverity,
      },
    };
  }));
  const chartHeight = 38 + 22 + (yPositions.at(-1) + 1.1) * heatmapCellSize;
  const chartWidth = chartHorizontalMargins + axisCategories.length * heatmapCellSize;
  const nextLayoutKey = JSON.stringify([heatmapDates, visiblePeople, heatmapCellSize, mobile]);
  container.style.height = `${chartHeight}px`;
  container.style.width = `${chartWidth}px`;
  if (heatmapChart && heatmapLayoutKey === nextLayoutKey && container.querySelector(".heatmap-chart-host")) {
    heatmapChart.series[0].setData(points, false, false, false);
    heatmapChart.redraw(false);
    return;
  }
  container.innerHTML = "";
  if (heatmapChart) heatmapChart.destroy();
  const stage = document.createElement("div");
  stage.className = "heatmap-stage";
  stage.style.width = `${chartWidth}px`;
  stage.style.height = `${chartHeight}px`;
  const chartHost = document.createElement("div");
  chartHost.className = "heatmap-chart-host";
  const frozenXAxis = document.createElement("div");
  frozenXAxis.className = "heatmap-frozen-x";
  frozenXAxis.innerHTML = axisCategories.map((label, index) => label
    ? `<span data-axis-x="${index}" style="left:${70 + (index + 0.5) * heatmapCellSize}px">${label}</span>`
    : "").join("");
  const frozenYAxis = document.createElement("div");
  frozenYAxis.className = "heatmap-frozen-y";
  const yAxisRange = yPositions.at(-1) + 1.1;
  frozenYAxis.innerHTML = yPositions.map((position, index) => (
    `<span style="top:${38 + ((position + 0.55) / yAxisRange) * (chartHeight - 38 - 22)}px">${visiblePeople[index]}</span>`
  )).join("");
  refreshLiveCharts();
  stage.append(chartHost, frozenXAxis, frozenYAxis);
  container.append(stage);
  heatmapChart = window.Highcharts.chart(chartHost, {
    chart: {
      type: "heatmap",
      width: chartWidth,
      height: chartHeight,
      backgroundColor: "transparent",
      animation: false,
      spacing: [0, 0, 0, 0],
      marginTop: 38,
      marginRight: 13,
      marginBottom: 22,
      marginLeft: 70,
      alignTicks: false,
      events: {
        render() { alignHeatmapDateLabels(this, frozenXAxis); },
      },
    },
    title: { text: undefined },
    accessibility: { enabled: false },
    credits: { enabled: false },
    legend: { enabled: false },
    xAxis: {
      type: "linear",
      opposite: true,
      offset: 2,
      min: -0.5,
      max: axisCategories.length - 0.5,
      startOnTick: false,
      endOnTick: false,
      tickPositions: axisCategories.map((_, index) => index),
      minPadding: 0,
      maxPadding: 0,
      lineWidth: 0,
      tickLength: 0,
      labels: {
        enabled: false,
      },
      title: { text: undefined },
    },
    yAxis: {
      type: "linear",
      reversed: true,
      offset: 4,
      min: -0.55,
      max: yPositions.at(-1) + 0.55,
      startOnTick: false,
      endOnTick: false,
      tickPositions: yPositions,
      minPadding: 0,
      maxPadding: 0,
      lineWidth: 0,
      tickLength: 0,
      gridLineWidth: 0,
      labels: {
        enabled: false,
      },
      title: { text: undefined },
    },
    tooltip: {
      enabled: !annotationMode,
      outside: true,
      useHTML: true,
      headerFormat: "",
      formatter() { return manualTooltipHTML((this.point || this).custom); },
      followTouchMove: !mobile,
      backgroundColor: "rgba(255, 255, 255, 0.98)",
      borderColor: "#b8c8da",
      borderRadius: 6,
      shadow: true,
      style: { color: "#26384f", fontSize: mobile ? "13px" : "10px" },
    },
    plotOptions: {
      series: {
        animation: false,
        clip: false,
        states: { inactive: { opacity: 1 } },
        point: { events: { click() {
          lastHeatmapPointClickAt = Date.now();
          if (this.options.custom.campusHidden) return;
          if (annotationMode) handleHeatmapAnnotationClick(this.options.custom.person, this.options.custom.dateKey);
          else handleHeatmapSwapClick(this.options.custom);
        } } },
      },
      heatmap: { clip: false, turboThreshold: 0, pointPadding: 0 },
    },
    series: [{
      type: "heatmap",
      name: "排班",
      data: points,
      borderWidth: 1,
      borderColor: "rgba(0, 0, 0, 0.38)",
      nullColor: colors.none,
      colsize: 1,
      rowsize: 1,
      pointPadding: 0,
      clip: false,
      turboThreshold: 0,
      states: { hover: { brightness: 0.06, borderColor: "rgba(0, 0, 0, 0.56)", borderWidth: 1 } },
      dataLabels: {
        enabled: true,
        crop: false,
        overflow: "allow",
        allowOverlap: true,
        formatter() { return this.point.options.custom?.marker || ""; },
        style: { color: "#27364a", fontSize: mobile ? "13px" : "9px", fontWeight: "700", textOutline: "none" },
      },
    }],
  });
  heatmapLayoutKey = nextLayoutKey;
  const yAxis = heatmapChart.yAxis[0];
  [...frozenYAxis.children].forEach((label, index) => {
    label.style.top = `${yAxis.toPixels(yPositions[index], false)}px`;
  });
}

function excelTextWidth(value) {
  let width = 0;
  for (const char of String(value ?? "")) {
    width += char.charCodeAt(0) > 255 ? 2.1 : 1.1;
  }
  return width;
}

function fitWorksheetColumns(sheet, { min = 8, max = 64, padding = 2 } = {}) {
  sheet.columns.forEach((column) => {
    let width = min;
    column.eachCell({ includeEmpty: false }, (cell) => {
      String(cell.value ?? "").split(/\r?\n/).forEach((line) => {
        width = Math.max(width, excelTextWidth(line) + padding);
      });
    });
    column.width = Math.min(width, max);
  });
}

let excelLibraryLoad;

function loadExcelLibrary() {
  if (window.ExcelJS) return Promise.resolve();
  if (!excelLibraryLoad) {
    excelLibraryLoad = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "./assets/exceljs.min.js";
      const fail = () => {
        script.remove();
        reject(new Error("Excel 工具加载失败，请重试"));
      };
      script.onload = () => window.ExcelJS ? resolve() : fail();
      script.onerror = fail;
      document.head.appendChild(script);
    }).catch(error => {
      excelLibraryLoad = null;
      throw error;
    });
  }
  return excelLibraryLoad;
}

async function exportExcel() {
  const button = document.querySelector("#export-button");
  button.disabled = true;
  button.textContent = "导出中…";
  try {
    await loadExcelLibrary();
    const workbook = new window.ExcelJS.Workbook();
    workbook.creator = "科室排班总览";
    const exportColumns = scheduleTableColumns({ forExcel: true });
    const totalSheet = workbook.addWorksheet("排班总表", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
    totalSheet.addRow(["日期", ...exportColumns.map(([, label]) => label)]);
    const header = totalSheet.getRow(1);
    header.height = 25;
    const exportColumnFills = Object.fromEntries(exportColumns.map(([id]) => {
      if (campusOfColumn(id) === "east") return [id, "FF" + tableColumnFill(id).slice(1).toUpperCase()];
      if (id.startsWith("xray-")) return [id, "FFFFF2CC"];
      if (id.startsWith("ct-")) return [id, "FFE0EAF6"];
      if (id.startsWith("us-")) return [id, "FFE3ECDB"];
      return [id, ""];
    }));
    const plainHeaderColumns = new Set(["night", "management", "outpatient", "outpatient-night", "expansion", "annual-leave"]);
    const exportGroup = (columnId) => {
      if (!columnId) return "date";
      if (columnId.startsWith("xray-")) return "xray";
      if (columnId.startsWith("ct-")) return "ct";
      if (columnId.startsWith("us-")) return "us";
      return "other";
    };
    const borderFor = (columnNumber, weekBoundary) => {
      const columnId = columnNumber === 1 ? "" : exportColumns[columnNumber - 2]?.[0];
      const nextId = exportColumns[columnNumber - 1]?.[0];
      const thickRight = Boolean(nextId) && exportGroup(columnId) !== exportGroup(nextId);
      const edge = (style) => ({ style, color: { argb: "FF667085" } });
      return {
        top: edge("thin"),
        left: edge("thin"),
        bottom: edge(weekBoundary ? "medium" : "thin"),
        right: edge(thickRight ? "medium" : "thin"),
      };
    };
    header.eachCell((cell, columnNumber) => {
      const columnId = columnNumber === 1 ? "" : exportColumns[columnNumber - 2]?.[0];
      const fill = exportColumnFills[columnId];
      if (!columnId || plainHeaderColumns.has(columnId)) {
        cell.font = { bold: true, color: { argb: "FF000000" } };
        cell.fill = { type: "pattern", pattern: "none" };
      } else {
        cell.font = { bold: true, color: { argb: fill ? "FF243244" : "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill || "FF175EA8" } };
      }
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = borderFor(columnNumber, false);
    });
    const dates = Object.keys(schedule).sort();
    dates.forEach((dateKey, index) => {
      const { day, weekday, date } = dateLabel(dateKey);
      const row = totalSheet.addRow([`${day} ${weekday}`, ...exportColumns.map(([id]) => {
        const names = orderCellNames(dateKey, id, id === coordinationColumnId ? coordinationEntries(schedule[dateKey]).map(({ name }) => name) : (schedule[dateKey][id] || []));
        if (ultrasoundSupervisionEnabled && id.startsWith("us-room-")) {
          return roomRosterEntries(schedule[dateKey], id, names).map(reportRosterEntryText).join("、");
        }
        return names.map((name) => displayReportName(name, id)).join("、");
      })]);
      row.eachCell((cell, columnNumber) => {
        const text = String(cell.value ?? "").trim();
        cell.alignment = { vertical: "middle", wrapText: true };
        cell.border = borderFor(columnNumber, date.getDay() === 0);
        if (!text) return;
        const columnId = columnNumber === 1 ? "" : exportColumns[columnNumber - 2]?.[0];
        const fill = exportColumnFills[columnId];
        if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
      });
      if (date.getDay() === 0 && index < dates.length - 1) totalSheet.addRow([]).height = 7;
    });
    fitWorksheetColumns(totalSheet, { min: 10, max: 90, padding: 6 });
    // 隐藏门诊夜班列，保留原始班次供再次导入。
    const clinicNightIndex = exportColumns.findIndex(([id]) => id === "outpatient-night");
    if (clinicNightIndex >= 0) totalSheet.getColumn(clinicNightIndex + 2).hidden = true;

    const heatmapSheet = workbook.addWorksheet("人员热力图", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
    heatmapSheet.addRow(["姓名", ...dates.map((dateKey) => new Date(`${dateKey}T00:00:00`).getDate())]);
    heatmapSheet.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FF344054" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF2FA" } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
    });
    const fillColors = {
      none: "FFE8EEF5",
      xray: "FF0090F2",
      ct: "FF00D781",
      us: "FFDD287A",
      other: "FFD7AF00",
      night: "FF0F4294",
      conflict: "FFDC2626",
    };
    const darkTextCategories = new Set(["none", "rest", "other", "day"]);
    const appearanceFor = (person, dateKey) => {
      const shifts = shiftsFor(person, dateKey);
      const key = `${person}::${dateKey}`;
      const preference = heatmapPreferenceForCell(preferences[key], manualPreferences[key]);
      const parsed = parsePreference(effectivePreference(preference, shifts));
      const restHonored = parsed.content === "rest" && shifts.length === 0;
      const category = mainHeatmapCategory(preference, shifts);
      const unmetRest = parsed.content === "rest" && !restHonored;
      const clear = !unmetRest && (category === "rest" || (parsed.content === "no-night" && shifts.length === 0));
      return {
        category: unmetRest ? "conflict" : category,
        marker: mainHeatmapMarker(person, preference, shifts, restHonored, dateKey),
        hasNight: hasDepartmentNight(shifts) || shifts.includes("outpatient-night"),
        clear,
      };
    };
    people.forEach((person) => {
      const row = heatmapSheet.addRow([person, ...dates.map((dateKey) => {
        const style = appearanceFor(person, dateKey);
        const nightMark = style.hasNight && style.marker !== "夜" && style.marker !== "门夜" ? "夜" : "";
        return `${style.marker}${nightMark}`;
      })]);
      row.height = 24;
      dates.forEach((dateKey, dateIndex) => {
        const style = appearanceFor(person, dateKey);
        const cell = row.getCell(dateIndex + 2);
        cell.fill = style.clear
          ? { type: "pattern", pattern: "none" }
          : { type: "pattern", pattern: "solid", fgColor: { argb: fillColors[style.category] || fillColors.none } };
        cell.font = { bold: true, color: { argb: darkTextCategories.has(style.category) ? "FF243244" : "FFFFFFFF" } };
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.border = { top: { style: "thin", color: { argb: "FF475467" } }, left: { style: "thin", color: { argb: "FF475467" } }, bottom: { style: "thin", color: { argb: "FF475467" } }, right: { style: "thin", color: { argb: "FF475467" } } };
      });
    });
    fitWorksheetColumns(heatmapSheet, { min: 4.5, max: 16, padding: 1.2 });
    const buffer = await workbook.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    link.href = url;
    const exportYear = String(formatPeriod(currentPeriodKey) || "").slice(0, 4) || "2026";
    const exportLabel = String(currentVersion?.label || "当前版本").replace(/（云端）$/, "");
    link.download = `科室排班 ${exportYear} ${exportLabel}.xlsx`;
    link.click();
    URL.revokeObjectURL(url);
    tableStatus = "Excel已导出";
    renderTable();
  } catch (error) {
    tableStatus = `导出失败：${error.message || "请稍后重试"}`;
    renderTable();
  } finally {
    button.disabled = false;
    button.textContent = "导出 Excel";
  }
}

function dateKeyFromExcelValue(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return [
      value.getFullYear(),
      String(value.getMonth() + 1).padStart(2, "0"),
      String(value.getDate()).padStart(2, "0"),
    ].join("-");
  }
  const text = String(value ?? "").trim();
  const match = text.match(/(\d{1,2})月(\d{1,2})日/);
  if (!match) return "";
  const month = Number(match[1]);
  const day = Number(match[2]);
  const periodStart = (currentPeriodKey || "").slice(0, 10);
  const reference = periodStart ? new Date(`${periodStart}T00:00:00`) : new Date();
  const year = [-1, 0, 1]
    .map((offset) => reference.getFullYear() + offset)
    .sort((left, right) => Math.abs(new Date(left, month - 1, day) - reference) - Math.abs(new Date(right, month - 1, day) - reference))[0];
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// 忽略☆、#、ん等标记和括号备注；姓名后紧跟“半”等备注字时按姓名前缀识别。
function namesFromExcelCell(text, knownPeople, unknownNames) {
  const longestFirst = [...knownPeople].sort((left, right) => right.length - left.length);
  const kept = [];
  String(text ?? "")
    .replace(/[（(][^）)]*[）)]/g, " ")
    .split(/[、,，/／\s]+/)
    .map((token) => token.replace(/[^\u4e00-\u9fff]/g, ""))
    .filter(Boolean)
    .forEach((token) => {
      const name = knownPeople.has(token) ? token : longestFirst.find((person) => token.startsWith(person));
      if (!name) unknownNames.add(token);
      else if (!kept.includes(name)) kept.push(name);
    });
  return kept;
}

function scheduleFromWorksheet(sheet) {
  const header = sheet.getRow(1);
  const columnIds = [];
  header.eachCell((cell, columnNumber) => {
    if (columnNumber === 1) return;
    const label = String(cell.text ?? cell.value ?? "").trim();
    const columnId = columnIdFromTableLabel(label);
    if (columnId) columnIds[columnNumber] = columnId;
  });
  if (!columnIds.some(Boolean)) throw new Error("未识别岗位列，请使用本页导出的「排班总表」");
  const knownPeople = new Set((latestRoster?.groups || groups).flatMap(([, names]) => names));
  const nextSchedule = {};
  const unknownNames = new Set();
  let dateCount = 0;
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const dateKey = dateKeyFromExcelValue(row.getCell(1).value);
    if (!dateKey) return;
    dateCount += 1;
    const day = {};
    columnIds.forEach((columnId, columnNumber) => {
      if (!columnId) return;
      const cell = row.getCell(columnNumber);
      const kept = namesFromExcelCell(cell.text ?? cell.value, knownPeople, unknownNames);
      if (!kept.length) return;
      if (columnId === coordinationColumnId) {
        kept.forEach((name) => {
          const target = coordinationColumnFor(name);
          day[target] = [...new Set([...(day[target] || []), name])];
        });
        return;
      }
      day[columnId] = hasDepartmentNight([columnId]) ? sortNightRoster(kept) : kept;
    });
    nextSchedule[dateKey] = day;
  });
  if (!dateCount) throw new Error("没有读到日期，请确认第一列是「9月28日 周一」这样的日期");
  const coveredColumns = new Set(columnIds.filter(Boolean).flatMap((columnId) => columnId === coordinationColumnId ? coordinationSourceColumns : [columnId]));
  if ([...coveredColumns].some((columnId) => columnId.startsWith("us-room-"))) coveredColumns.add("us-report");
  return { schedule: nextSchedule, coveredColumns: [...coveredColumns], unknownNames: [...unknownNames] };
}

// 与已有周期重叠最多的那个周期；Excel 大部分日期不在任何已有周期时，按完整周新建周期。
function importTargetPeriod(dateKeys, periodKeys) {
  const inPeriod = (dateKey, periodKey) => {
    const [start, end] = periodKey.split("_");
    return dateKey >= start && dateKey <= end;
  };
  let best = "";
  let bestCount = 0;
  periodKeys.forEach((periodKey) => {
    const count = dateKeys.filter((dateKey) => inPeriod(dateKey, periodKey)).length;
    if (count > bestCount) {
      best = periodKey;
      bestCount = count;
    }
  });
  const uncovered = dateKeys.filter((dateKey) => !periodKeys.some((periodKey) => inPeriod(dateKey, periodKey)));
  if (best && bestCount >= uncovered.length) return best;
  let end = uncovered.at(-1);
  while (new Date(`${end}T00:00:00`).getDay() !== 0) end = dateKeyPlusDay(end, 1);
  const plan = nextPeriodPlan([...periodKeys].sort().at(-1));
  if (plan && uncovered[0] >= plan.start) {
    const planEnd = periodKeyFrom(plan.start, plan.defaultWeeks).split("_")[1];
    return `${plan.start}_${end > planEnd ? end : planEnd}`;
  }
  let start = uncovered[0];
  while (new Date(`${start}T00:00:00`).getDay() !== 1) start = dateKeyPlusDay(start, -1);
  return `${start}_${end}`;
}

async function importBaseFor(periodKey, knownVersions) {
  if (periodKey === currentPeriodKey) {
    return { schedule: cloneData(schedule), preferences: cloneData(preferences), manualPreferences: cloneData(manualPreferences), supervision: ultrasoundSupervisionEnabled, source: currentVersion?.payload };
  }
  const meta = knownVersions
    .filter((item) => item.periodKey === periodKey)
    .sort((left, right) => versionNumberOf(right) - versionNumberOf(left))[0];
  if (!meta) return { schedule: {}, preferences: {}, manualPreferences: {}, supervision: ultrasoundSupervisionEnabled };
  if (!meta.payload) meta.payload = cloneData((await ScheduleApi.getVersion(meta.id)).version.payload);
  let basePreferences = annotationsByPeriod.get(periodKey);
  if (!basePreferences) {
    const annotations = await ScheduleApi.getAnnotations(annotationKeyFor(periodKey)).catch(() => null);
    basePreferences = annotations?.found ? annotations.annotations?.preferences : meta.payload.preferences;
  }
  return {
    schedule: migrateEastColumns(scheduleWithinPeriod(meta.payload.schedule, periodKey), meta.payload.campuses),
    preferences: cloneData(basePreferences || {}),
    manualPreferences: await fetchManualPreferences(periodKey, basePreferences || {}),
    supervision: Boolean(meta.payload.ultrasoundSupervision?.enabled),
    source: meta.payload,
  };
}

async function importExcelFile(file) {
  const button = document.querySelector("#import-button");
  const originalText = button?.textContent || "导入 Excel";
  const previousSchedule = schedule;
  const previousPreferences = preferences;
  const previousManualPreferences = manualPreferences;
  const previousSupervision = ultrasoundSupervisionEnabled;
  try {
    if (button) {
      button.disabled = true;
      button.textContent = "导入中…";
    }
    if (!canEdit && !(await enterEditorMode())) return;
    if (!globalThis.ScheduleApi) throw new Error("排班云端接口未加载");
    await ScheduleApi.ensureAccess();
    await loadExcelLibrary();
    const workbook = new window.ExcelJS.Workbook();
    await workbook.xlsx.load(await file.arrayBuffer());
    const sheet = workbook.getWorksheet("排班总表") || workbook.worksheets[0];
    if (!sheet) throw new Error("Excel 里没有工作表");
    const imported = scheduleFromWorksheet(sheet);
    let cloudVersions = [];
    try { cloudVersions = await fetchCloudVersions(); } catch { cloudVersions = []; }
    const knownVersions = [...new Map([...cloudVersions, ...versions].map((item) => [item.id, item])).values()];
    const importedDates = Object.keys(imported.schedule).sort();
    const periodKey = importTargetPeriod(importedDates, [...new Set(knownVersions.map((item) => item.periodKey).filter(Boolean))]);
    const [periodStart, periodEnd] = periodKey.split("_");
    const appliedDates = importedDates.filter((dateKey) => dateKey >= periodStart && dateKey <= periodEnd);
    const base = await importBaseFor(periodKey, knownVersions);
    const merged = base.schedule;
    for (let dateKey = periodStart; dateKey <= periodEnd; dateKey = dateKeyPlusDay(dateKey, 1)) merged[dateKey] ||= {};
    appliedDates.forEach((dateKey) => {
      const day = { ...merged[dateKey] };
      imported.coveredColumns.forEach((columnId) => delete day[columnId]);
      merged[dateKey] = { ...day, ...imported.schedule[dateKey] };
    });
    for (const [dateKey, day] of Object.entries(merged)) {
      const issue = staffRuleIssue(day, dateKey);
      if (issue) throw new Error(`${dateKey} ${issue}`);
    }
    schedule = merged;
    ultrasoundSupervisionEnabled = base.supervision;
    normalizeNightRosters();
    applyUltrasoundAllocation();
    keepHeatmapMarksAfterImport(base.preferences, appliedDates);
    const importedPreferences = cloneData(preferences);
    const payload = {
      version: Math.max(29, currentVersion?.versionNumber || 0, ...knownVersions.map(versionNumberOf)) + 1,
      label: nextScheduleLabel(knownVersions, periodKey),
      status: "Excel导入",
      periodKey,
      savedAt: new Date().toISOString(),
      ...(base.source?.closures ? { closures: cloneData(base.source.closures) } : {}),
      ...(base.source?.cellOrders ? { cellOrders: cloneData(base.source.cellOrders) } : {}),
      ...(ultrasoundSupervisionEnabled ? { ultrasoundSupervision: { enabled: true } } : {}),
      preferences: importedPreferences,
      schedule: cloneData(schedule),
    };
    schedule = previousSchedule;
    preferences = previousPreferences;
    manualPreferences = previousManualPreferences;
    ultrasoundSupervisionEnabled = previousSupervision;
    const cloudResult = await ScheduleApi.createVersion(payload);
    const cloudVersion = cloudResult.version;
    const meta = makeCloudMeta(cloudVersion, cloudVersion.payload || payload);
    meta.revision = Number(cloudVersion.revision || 1);
    knownVersions.push(meta);
    versions = [...new Map(knownVersions.map((item) => [item.id, item])).values()]
      .sort((left, right) => versionNumberOf(right) - versionNumberOf(left));
    annotationsByPeriod.set(periodKey, cloneData(importedPreferences));
    manualAnnotationsByPeriod.set(periodKey, cloneData(base.manualPreferences || {}));
    await loadVersion(meta.id);
    queueAnnotationSave();
    const skipped = importedDates.length - appliedDates.length;
    const skippedNote = skipped ? `，${skipped}天不在本周期已跳过` : "";
    const unknownNote = imported.unknownNames.length
      ? `，已忽略${imported.unknownNames.length}个未知名：${imported.unknownNames.slice(0, 4).join("、")}`
      : "";
    tableStatus = `已覆盖${appliedDates.length}天并保存为${cloudVersion.label}${skippedNote}${unknownNote}`;
    annotationStatus = tableStatus;
    updateAnnotationToolbar();
    renderTable();
  } catch (error) {
    schedule = previousSchedule;
    preferences = previousPreferences;
    manualPreferences = previousManualPreferences;
    ultrasoundSupervisionEnabled = previousSupervision;
    tableStatus = error.message === "已取消设备配对"
      ? "已取消管理员登录，本次未导入"
      : `导入失败：${error.message || "请确认文件是本页导出的排班总表"}`;
    renderTable();
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }
  }
}

const icsShiftTimes = { white: [[8, 10], [17, 0]], night: [[17, 0], [21, 30]] };
const icsAllDayLabels = { "annual-leave": "年假", expansion: "拓展", management: "管理" };

function icsEscape(text) {
  return String(text)
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function icsFold(line) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 74) return line;
  const chunks = [];
  let current = "";
  let bytes = 0;
  let limit = 74;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > limit) {
      chunks.push(current);
      current = "";
      bytes = 0;
      limit = 73;
    }
    current += char;
    bytes += size;
  }
  chunks.push(current);
  return chunks.join("\r\n ");
}

function icsUtcStamp(dateKey, [hour, minute]) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour - 8, minute))
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

function icsDateValue(dateKey, offsetDays = 0) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + offsetDays))
    .toISOString()
    .slice(0, 10)
    .replace(/-/g, "");
}

function personCalendarEvents(person) {
  const events = [];
  Object.keys(schedule).sort().forEach((dateKey) => {
    const whiteLabels = whiteShiftIdsFor(person, dateKey).map((shiftId) => shiftLabelById[shiftId] || shiftId);
    if (whiteLabels.length) events.push({ kind: "white", dateKey, summary: whiteLabels.join("、") });
    if (hasNightShift(person, dateKey)) events.push({ kind: "night", dateKey, summary: "夜班" });
    const restLabel = icsAllDayLabels[parsePreference(preferences[`${person}::${dateKey}`]).content];
    if (restLabel) events.push({ kind: "allday", dateKey, summary: restLabel });
  });
  return events;
}

function buildPersonCalendar(person, events) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const versionLabel = currentVersion?.label || "当前版本";
  const personIndex = Math.max(people.indexOf(person), 0);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//VetVault//科室排班//CN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(`${person} 排班 ${versionLabel}`)}`,
    "X-WR-TIMEZONE:Asia/Shanghai",
  ];
  events.forEach(({ kind, dateKey, summary }) => {
    const timeRange = kind === "night" ? "17:00-21:30" : kind === "white" ? "08:10-17:00" : "全天";
    lines.push(
      "BEGIN:VEVENT",
      `UID:${dateKey.replace(/-/g, "")}-${kind}-${personIndex}@vetvault-schedule`,
      `DTSTAMP:${stamp}`,
      ...(kind === "allday"
        ? [`DTSTART;VALUE=DATE:${icsDateValue(dateKey)}`, `DTEND;VALUE=DATE:${icsDateValue(dateKey, 1)}`]
        : [`DTSTART:${icsUtcStamp(dateKey, icsShiftTimes[kind][0])}`, `DTEND:${icsUtcStamp(dateKey, icsShiftTimes[kind][1])}`]),
      `SUMMARY:${icsEscape(summary)}`,
      `DESCRIPTION:${icsEscape(`${person}｜${timeRange}｜${versionLabel}`)}`,
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  });
  lines.push("END:VCALENDAR");
  return `${lines.map(icsFold).join("\r\n")}\r\n`;
}

function exportPersonCalendar(person) {
  if (!person) return;
  const events = personCalendarEvents(person);
  if (!events.length) {
    tableStatus = `${person}在本期没有排班，未生成日历文件`;
    renderTable();
    return;
  }
  const url = URL.createObjectURL(new Blob([buildPersonCalendar(person, events)], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${person}_排班_${currentVersion?.label || "当前版本"}.ics`;
  link.click();
  URL.revokeObjectURL(url);
  const nightCount = events.filter((event) => event.kind === "night").length;
  const whiteCount = events.filter((event) => event.kind === "white").length;
  tableStatus = `已导出${person}的日历文件（白班${whiteCount}天、夜班${nightCount}天），可导入 Google 日历等应用`;
  renderTable();
}

function calendarDefaultPerson() {
  const searched = query.trim();
  if (!searched) return people[0];
  const exact = people.find((person) => person === searched);
  if (exact) return exact;
  const matches = people.filter((person) => personMatchesQuery(person, searched));
  return matches.length === 1 ? matches[0] : people[0];
}

function openCalendarExportDialog() {
  const overlay = document.createElement("div");
  overlay.className = "calendar-dialog-overlay";
  const panel = document.createElement("section");
  panel.className = "calendar-dialog";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "calendarDialogTitle");
  panel.innerHTML = `
    <h2 id="calendarDialogTitle">导出个人日历</h2>
    <form>
      <label for="calendar-person-select">选择人员</label>
      <select id="calendar-person-select">${groups.map(([group, names]) => (
        `<optgroup label="${group}">${names.map((name) => `<option value="${name}">${name}</option>`).join("")}</optgroup>`
      )).join("")}</select>
      <div class="calendar-dialog-actions">
        <button type="button" data-calendar-cancel>取消</button>
        <button type="submit" class="primary">导出</button>
      </div>
    </form>`;
  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  document.body.classList.add("calendar-dialog-open");
  const select = panel.querySelector("select");
  select.value = calendarDefaultPerson();
  const cleanup = () => {
    document.removeEventListener("keydown", handleKeydown);
    document.body.classList.remove("calendar-dialog-open");
    overlay.remove();
  };
  const handleKeydown = (event) => {
    if (event.key === "Escape") cleanup();
  };
  panel.querySelector("form").addEventListener("submit", (event) => {
    event.preventDefault();
    const person = select.value;
    cleanup();
    exportPersonCalendar(person);
  });
  panel.querySelector("[data-calendar-cancel]").addEventListener("click", cleanup);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) cleanup();
  });
  document.addEventListener("keydown", handleKeydown);
  select.focus();
}

function roomCountsByPerson() {
  const emptyCounts = () => Object.fromEntries(workloadChartSeries.map(([seriesId]) => [seriesId, 0]));
  const counts = new Map(people.map((person) => [person, emptyCounts()]));
  Object.values(schedule).forEach((day) => {
    workloadChartSeries.forEach(([seriesId, , , matches]) => {
      Object.entries(day || {}).forEach(([columnId, names]) => {
        if (!Array.isArray(names) || !matches(columnId)) return;
        names.forEach((person) => {
          const entry = counts.get(person);
          if (entry) entry[seriesId] += 1;
        });
      });
    });
  });
  return counts;
}

function refreshLiveCharts() {
  renderRoomChart();
  renderEchoStatsChart();
  renderXrayReportStatsChart();
  renderWeekendStatsChart();
  renderCampusStatsChart();
}

function queueLiveChartsRefresh() {
  if (liveChartsRefreshPending) return;
  liveChartsRefreshPending = true;
  window.requestAnimationFrame(() => {
    liveChartsRefreshPending = false;
    refreshLiveCharts();
  });
}

function statsTooltipTitle(x, names) {
  const person = typeof x === "number" ? names[x] : x;
  return `<b>${person || ""}</b>`;
}

function renderRoomChart() {
  const host = document.querySelector("#room-chart");
  if (!host || !window.Highcharts) return;
  const counts = roomCountsByPerson();
  const groupBoundaries = people
    .map((person, index) => (index > 0 && groupByPerson.get(person) !== groupByPerson.get(people[index - 1])
      ? index - 0.5
      : null))
    .filter((value) => value !== null);
  if (roomChart && roomChart.series.length === workloadChartSeries.length) {
    workloadChartSeries.forEach(([seriesId], index) => {
      roomChart.series[index].setData(people.map((person) => counts.get(person)[seriesId]), false);
    });
    roomChart.redraw();
    return;
  }
  if (roomChart) {
    roomChart.destroy();
    roomChart = null;
  }
  roomChart = window.Highcharts.chart(host, {
    chart: { type: "column", backgroundColor: "transparent", spacing: [10, 6, 4, 6] },
    title: { text: undefined },
    accessibility: { enabled: false },
    credits: { enabled: false },
    legend: { align: "right", verticalAlign: "top", itemStyle: { fontSize: "9.5px", fontWeight: "700" } },
    xAxis: {
      categories: people,
      labels: { rotation: -60, style: { fontSize: "9px", color: "#26384f" } },
      lineColor: "#dce4ed",
      tickLength: 0,
      plotLines: groupBoundaries.map((value) => ({ value, color: "#c9d6e4", width: 1, dashStyle: "Dash" })),
    },
    yAxis: {
      min: 0,
      allowDecimals: false,
      title: { text: "天数", style: { fontSize: "9.5px", color: "#667085" } },
      gridLineColor: "#eef2f7",
      stackLabels: { enabled: true, style: { fontSize: "9px", fontWeight: "800", color: "#0b2440", textOutline: "none" } },
    },
    tooltip: {
      shared: false,
      style: { fontSize: "10px" },
      formatter() {
        const dot = `<span style="color:${this.series.color}">●</span>`;
        const total = Number.isFinite(this.total) ? `（合计：${this.total}天）` : "";
        return `${statsTooltipTitle(this.x, people)}<br>${dot} ${this.series.name}：<b>${this.y}天</b>${total}`;
      },
    },
    plotOptions: {
      column: {
        stacking: "normal",
        borderWidth: 0,
        maxPointWidth: 21,
        animation: false,
        stickyTracking: false,
        states: {
          hover: {
            brightness: 0.08,
            borderColor: "#0b2440",
            borderWidth: 1.5,
          },
          inactive: {
            opacity: 0.28,
          },
        },
        dataLabels: {
          enabled: true,
          style: { fontSize: "9px", fontWeight: "700", textOutline: "none" },
          formatter() {
            return this.y ? this.y : null;
          },
        },
      },
    },
    series: workloadChartSeries.map(([seriesId, name, color]) => ({
      name,
      color,
      data: people.map((person) => counts.get(person)[seriesId]),
    })),
  });
}

function isEchoRoomColumn(columnId) {
  return columnId === "us-room-4" || columnId === "us-echo-east";
}

function isXrayReportColumn(columnId) {
  return columnId === "xray-report" || columnId === "xray-report-east";
}

function latestCloudVersionForPeriod(periodKey) {
  return versions
    .filter((item) => item.cloud && item.periodKey === periodKey)
    .sort((left, right) => versionNumberOf(right) - versionNumberOf(left))[0] || null;
}

function echoHistoryPeriodKeys(periodKey = currentPeriodKey) {
  const keys = knownPeriodKeys().filter((key) => !periodKey || key <= periodKey);
  if (periodKey && !keys.includes(periodKey)) keys.push(periodKey);
  return keys.sort();
}

function allHistoryPeriodKeys(periodKey = currentPeriodKey) {
  const keys = [...knownPeriodKeys()];
  if (periodKey && !keys.includes(periodKey)) keys.push(periodKey);
  return keys.sort();
}

function echoPeriodShortLabel(periodKey) {
  const month = periodMonth(periodKey);
  return month ? `${month}月` : formatPeriod(periodKey);
}

function collectSourcesForPeriodKeys(keys) {
  return keys.map((key) => {
    if (key === currentPeriodKey) {
      return {
        periodKey: key,
        monthLabel: echoPeriodShortLabel(key),
        versionLabel: currentVersion?.label || formatPeriod(key),
        scheduleData: schedule,
        loaded: true,
        isCurrent: true,
      };
    }
    const meta = latestCloudVersionForPeriod(key);
    return {
      periodKey: key,
      monthLabel: echoPeriodShortLabel(key),
      versionLabel: meta?.label || formatPeriod(key),
      meta,
      scheduleData: meta?.payload?.schedule || null,
      loaded: Boolean(meta?.payload?.schedule),
      isCurrent: false,
    };
  });
}

function collectEchoSources(periodKey = currentPeriodKey) {
  return collectSourcesForPeriodKeys(echoHistoryPeriodKeys(periodKey));
}

function collectXrayReportSources(periodKey = currentPeriodKey) {
  return collectSourcesForPeriodKeys(allHistoryPeriodKeys(periodKey));
}

function stackedColumnStatsByPerson(sources, targetGroups, matchesColumn) {
  const targetPeople = people.filter((person) => targetGroups.has(groupByPerson.get(person)));
  const counts = new Map(targetPeople.map((person) => [person, { weekday: 0, weekend: 0, byPeriod: [] }]));
  sources.forEach((source) => {
    if (!source.loaded || !source.scheduleData) return;
    const [startDate, endDate] = String(source.periodKey || "").split("_");
    const periodMap = new Map(targetPeople.map((person) => [person, { weekday: 0, weekend: 0 }]));
    Object.entries(source.scheduleData).forEach(([dateKey, day]) => {
      if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
      if (startDate && endDate && (dateKey < startDate || dateKey > endDate)) return;
      const matched = new Set();
      Object.entries(day).forEach(([columnId, names]) => {
        if (!Array.isArray(names) || !matchesColumn(columnId)) return;
        names.forEach((person) => {
          if (periodMap.has(person)) matched.add(person);
        });
      });
      if (!matched.size) return;
      const dayOfWeek = new Date(`${dateKey}T00:00:00`).getDay();
      const bucket = (dayOfWeek === 0 || dayOfWeek === 6) ? "weekend" : "weekday";
      matched.forEach((person) => {
        periodMap.get(person)[bucket] += 1;
      });
    });
    targetPeople.forEach((person) => {
      const entry = counts.get(person);
      const periodEntry = periodMap.get(person);
      entry.weekday += periodEntry.weekday;
      entry.weekend += periodEntry.weekend;
      entry.byPeriod.push({
        monthLabel: source.monthLabel,
        versionLabel: source.versionLabel,
        weekday: periodEntry.weekday,
        weekend: periodEntry.weekend,
        total: periodEntry.weekday + periodEntry.weekend,
      });
    });
  });
  return { targetPeople, counts };
}

function echoStatsByPerson(sources) {
  return stackedColumnStatsByPerson(sources, echoChartGroups, isEchoRoomColumn);
}

function xrayReportStatsByPerson(sources) {
  return stackedColumnStatsByPerson(sources, xrayReportChartGroups, isXrayReportColumn);
}

async function loadEchoHistory(periodKey = currentPeriodKey) {
  const sources = collectXrayReportSources(periodKey);
  const missing = sources
    .filter((source) => !source.isCurrent && source.meta && !source.loaded)
    .map((source) => source.meta);
  if (!missing.length) {
    echoHistoryLoading = false;
    return;
  }
  const requestId = ++echoHistoryRequestId;
  echoHistoryLoading = true;
  echoHistoryError = false;
  renderEchoStatsChart();
  renderXrayReportStatsChart();
  const results = await Promise.allSettled(missing.map((meta) => fetchVersionPayload(meta)));
  if (requestId !== echoHistoryRequestId || periodKey !== currentPeriodKey) return;
  echoHistoryLoading = false;
  echoHistoryError = results.some((item) => item.status === "rejected");
  renderEchoStatsChart();
  renderXrayReportStatsChart();
}

function renderEchoStatsChart() {
  const host = document.querySelector("#echo-chart");
  const metaNode = document.querySelector("#echo-chart-meta");
  const sources = collectEchoSources(currentPeriodKey);
  if (metaNode) {
    const labels = sources
      .filter((source) => source.loaded)
      .map((source) => (source.isCurrent ? `${source.versionLabel}（当前）` : source.versionLabel));
    let summary = labels.length ? `累计（每月最新一版）：${labels.join("、")}` : "";
    if (echoHistoryLoading) summary += summary ? "（正在载入以往排班…）" : "正在载入以往排班…";
    else if (echoHistoryError) summary += "（部分以往排班读取失败）";
    metaNode.textContent = summary;
  }
  if (!host || !window.Highcharts) return;
  const { targetPeople, counts } = echoStatsByPerson(sources);
  echoStatsSnapshot = { people: targetPeople, counts };
  const groupBoundaries = targetPeople
    .map((person, index) => (index > 0 && groupByPerson.get(person) !== groupByPerson.get(targetPeople[index - 1])
      ? index - 0.5
      : null))
    .filter((value) => value !== null);
  const existingCategories = echoStatsChart?.xAxis?.[0]?.categories || [];
  const sameCategories = existingCategories.length === targetPeople.length
    && existingCategories.every((name, index) => name === targetPeople[index]);
  if (echoStatsChart && sameCategories && echoStatsChart.series.length === echoChartSeries.length) {
    echoChartSeries.forEach(([seriesId], index) => {
      echoStatsChart.series[index].setData(targetPeople.map((person) => counts.get(person)[seriesId]), false);
    });
    echoStatsChart.redraw();
    return;
  }
  if (echoStatsChart) {
    echoStatsChart.destroy();
    echoStatsChart = null;
  }
  echoStatsChart = window.Highcharts.chart(host, {
    chart: { type: "column", backgroundColor: "transparent", spacing: [10, 6, 4, 6] },
    title: { text: undefined },
    accessibility: { enabled: false },
    credits: { enabled: false },
    legend: { align: "right", verticalAlign: "top", itemStyle: { fontSize: "9.5px", fontWeight: "700" } },
    xAxis: {
      categories: targetPeople,
      labels: { rotation: 0, style: { fontSize: "10px", color: "#26384f" } },
      lineColor: "#dce4ed",
      tickLength: 0,
      plotLines: groupBoundaries.map((value) => ({ value, color: "#c9d6e4", width: 1, dashStyle: "Dash" })),
    },
    yAxis: {
      min: 0,
      allowDecimals: false,
      title: { text: "次数", style: { fontSize: "9.5px", color: "#667085" } },
      gridLineColor: "#eef2f7",
      stackLabels: { enabled: true, style: { fontSize: "9.5px", fontWeight: "800", color: "#0b2440", textOutline: "none" } },
    },
    tooltip: {
      shared: false,
      style: { fontSize: "10px" },
      formatter() {
        const names = echoStatsSnapshot.people;
        const person = typeof this.x === "number" ? names[this.x] : this.x;
        const group = groupByPerson.get(person) || "";
        const entry = echoStatsSnapshot.counts.get(person);
        const dot = `<span style="color:${this.series.color}">●</span>`;
        const total = Number.isFinite(this.total) ? `（合计：${this.total}次）` : "";
        const breakdown = (entry?.byPeriod || [])
          .map((item) => (item.weekend ? `${item.monthLabel} ${item.total}（周末${item.weekend}）` : `${item.monthLabel} ${item.total}`))
          .join(" · ");
        return `<b>${person || ""}</b>${group ? `（${group}）` : ""}<br>${dot} ${this.series.name}：<b>${this.y}次</b>${total}`
          + (breakdown ? `<br><span style="color:#667085">各月：${breakdown}</span>` : "");
      },
    },
    plotOptions: {
      column: {
        stacking: "normal",
        borderWidth: 0,
        maxPointWidth: 28,
        animation: false,
        stickyTracking: false,
        states: {
          hover: {
            brightness: 0.08,
            borderColor: "#0b2440",
            borderWidth: 1.5,
          },
          inactive: {
            opacity: 0.28,
          },
        },
        dataLabels: {
          enabled: true,
          style: { fontSize: "9px", fontWeight: "700", textOutline: "none", color: "#ffffff" },
          formatter() {
            return this.y ? this.y : null;
          },
        },
      },
    },
    series: echoChartSeries.map(([seriesId, name, color]) => ({
      name,
      color,
      data: targetPeople.map((person) => counts.get(person)[seriesId]),
    })),
  });
}

function renderXrayReportStatsChart() {
  const host = document.querySelector("#xray-report-chart");
  const metaNode = document.querySelector("#xray-report-chart-meta");
  const sources = collectXrayReportSources(currentPeriodKey);
  if (metaNode) {
    const labels = sources
      .filter((source) => source.loaded)
      .map((source) => (source.isCurrent ? `${source.versionLabel}（当前）` : source.versionLabel));
    let summary = labels.length ? `累计（所有排班每月最新一版）：${labels.join("、")}` : "";
    if (echoHistoryLoading) summary += summary ? "（正在载入其余周期…）" : "正在载入其余周期…";
    else if (echoHistoryError) summary += "（部分周期读取失败）";
    metaNode.textContent = summary;
  }
  if (!host || !window.Highcharts) return;
  const { targetPeople, counts } = xrayReportStatsByPerson(sources);
  xrayReportStatsSnapshot = { people: targetPeople, counts };
  const existingCategories = xrayReportStatsChart?.xAxis?.[0]?.categories || [];
  const sameCategories = existingCategories.length === targetPeople.length
    && existingCategories.every((name, index) => name === targetPeople[index]);
  if (xrayReportStatsChart && sameCategories && xrayReportStatsChart.series.length === xrayReportChartSeries.length) {
    xrayReportChartSeries.forEach(([seriesId], index) => {
      xrayReportStatsChart.series[index].setData(targetPeople.map((person) => counts.get(person)[seriesId]), false);
    });
    xrayReportStatsChart.redraw();
    return;
  }
  if (xrayReportStatsChart) {
    xrayReportStatsChart.destroy();
    xrayReportStatsChart = null;
  }
  xrayReportStatsChart = window.Highcharts.chart(host, {
    chart: { type: "column", backgroundColor: "transparent", spacing: [10, 6, 4, 6] },
    title: { text: undefined },
    accessibility: { enabled: false },
    credits: { enabled: false },
    legend: { align: "right", verticalAlign: "top", itemStyle: { fontSize: "9.5px", fontWeight: "700" } },
    xAxis: {
      categories: targetPeople,
      labels: { rotation: 0, style: { fontSize: "10px", color: "#26384f" } },
      lineColor: "#dce4ed",
      tickLength: 0,
    },
    yAxis: {
      min: 0,
      allowDecimals: false,
      title: { text: "次数", style: { fontSize: "9.5px", color: "#667085" } },
      gridLineColor: "#eef2f7",
      stackLabels: { enabled: true, style: { fontSize: "9.5px", fontWeight: "800", color: "#0b2440", textOutline: "none" } },
    },
    tooltip: {
      shared: false,
      style: { fontSize: "10px" },
      formatter() {
        const names = xrayReportStatsSnapshot.people;
        const person = typeof this.x === "number" ? names[this.x] : this.x;
        const group = groupByPerson.get(person) || "";
        const entry = xrayReportStatsSnapshot.counts.get(person);
        const dot = `<span style="color:${this.series.color}">●</span>`;
        const total = Number.isFinite(this.total) ? `（合计：${this.total}次）` : "";
        const breakdown = (entry?.byPeriod || [])
          .map((item) => (item.weekend ? `${item.monthLabel} ${item.total}（周末${item.weekend}）` : `${item.monthLabel} ${item.total}`))
          .join(" · ");
        return `<b>${person || ""}</b>${group ? `（${group}）` : ""}<br>${dot} ${this.series.name}：<b>${this.y}次</b>${total}`
          + (breakdown ? `<br><span style="color:#667085">各月：${breakdown}</span>` : "");
      },
    },
    plotOptions: {
      column: {
        stacking: "normal",
        borderWidth: 0,
        maxPointWidth: 34,
        animation: false,
        stickyTracking: false,
        states: {
          hover: {
            brightness: 0.08,
            borderColor: "#0b2440",
            borderWidth: 1.5,
          },
          inactive: {
            opacity: 0.28,
          },
        },
        dataLabels: {
          enabled: true,
          style: { fontSize: "9.5px", fontWeight: "700", textOutline: "none", color: "#ffffff" },
          formatter() {
            return this.y ? this.y : null;
          },
        },
      },
    },
    series: xrayReportChartSeries.map(([seriesId, name, color]) => ({
      name,
      color,
      data: targetPeople.map((person) => counts.get(person)[seriesId]),
    })),
  });
}

function personWorksOnScheduleDay(person, dateKey) {
  return streakDayKind(person, dateKey) === "work";
}

function weekendStatsByPerson() {
  const dates = Object.keys(schedule).sort();
  const saturdays = dates.filter((dateKey) => new Date(`${dateKey}T00:00:00`).getDay() === 6);
  return new Map(people.map((person) => {
    const doubleWeekends = saturdays.filter((saturday) => {
      const sunday = new Date(`${saturday}T00:00:00`);
      sunday.setDate(sunday.getDate() + 1);
      const sundayKey = [
        sunday.getFullYear(),
        String(sunday.getMonth() + 1).padStart(2, "0"),
        String(sunday.getDate()).padStart(2, "0"),
      ].join("-");
      return personWorksOnScheduleDay(person, saturday)
        && personWorksOnScheduleDay(person, sundayKey);
    }).length;
    const weekendNights = dates.filter(dateKey => {
      const day = new Date(`${dateKey}T00:00:00`).getDay();
      return (day === 0 || day === 6) && hasWeekendNightShift(person, dateKey);
    }).length;
    return [person, { doubleWeekends, weekendNights }];
  }));
}

function renderWeekendStatsChart() {
  const host = document.querySelector("#weekend-stats-chart");
  if (!host || !window.Highcharts) return;
  const counts = weekendStatsByPerson();
  const groupBoundaries = people
    .map((person, index) => (index > 0 && groupByPerson.get(person) !== groupByPerson.get(people[index - 1])
      ? index - 0.5
      : null))
    .filter((value) => value !== null);
  const seriesData = [
    {
      name: "双周末",
      color: "rgba(0, 144, 242, 0.82)",
      data: people.map((person) => counts.get(person).doubleWeekends),
    },
    {
      name: "周末夜班",
      color: "rgba(15, 66, 148, 0.88)",
      data: people.map((person) => counts.get(person).weekendNights),
    },
  ];
  if (weekendStatsChart && weekendStatsChart.series.length === seriesData.length
    && weekendStatsChart.options?.plotOptions?.column?.stacking === "normal") {
    seriesData.forEach((series, index) => {
      weekendStatsChart.series[index].setData(series.data, false);
    });
    weekendStatsChart.redraw();
    return;
  }
  if (weekendStatsChart) {
    weekendStatsChart.destroy();
    weekendStatsChart = null;
  }
  weekendStatsChart = window.Highcharts.chart(host, {
    chart: { type: "column", backgroundColor: "transparent", spacing: [10, 6, 4, 6] },
    title: { text: undefined },
    accessibility: { enabled: false },
    credits: { enabled: false },
    legend: { align: "right", verticalAlign: "top", itemStyle: { fontSize: "9.5px", fontWeight: "700" } },
    xAxis: {
      categories: people,
      labels: { rotation: -60, style: { fontSize: "9px", color: "#26384f" } },
      lineColor: "#dce4ed",
      tickLength: 0,
      plotLines: groupBoundaries.map((value) => ({ value, color: "#c9d6e4", width: 1, dashStyle: "Dash" })),
    },
    yAxis: {
      min: 0,
      allowDecimals: false,
      title: { text: "次数", style: { fontSize: "9.5px", color: "#667085" } },
      gridLineColor: "#eef2f7",
      stackLabels: {
        enabled: true,
        style: { fontSize: "8.5px", fontWeight: "700", color: "#344054", textOutline: "none" },
      },
    },
    tooltip: {
      shared: false,
      style: { fontSize: "10px" },
      formatter() {
        const dot = `<span style="color:${this.series.color}">●</span>`;
        return `${statsTooltipTitle(this.x, people)}<br>${dot} ${this.series.name}：<b>${this.y}次</b>`;
      },
    },
    plotOptions: {
      column: {
        stacking: "normal",
        borderWidth: 0,
        maxPointWidth: 15,
        animation: false,
        stickyTracking: false,
        states: {
          hover: {
            brightness: 0.08,
            borderColor: "#0b2440",
            borderWidth: 1.5,
          },
          inactive: {
            opacity: 0.28,
          },
        },
        dataLabels: {
          enabled: true,
          style: { fontSize: "8.5px", fontWeight: "700", textOutline: "none", color: "#ffffff" },
          formatter() {
            return this.y ? this.y : null;
          },
        },
      },
    },
    series: seriesData,
  });
}

function campusCountsByPerson() {
  const counts = new Map(people.map((person) => [person, { west: 0, east: 0 }]));
  Object.values(schedule).forEach((day) => {
    const westPeople = new Set();
    const eastPeople = new Set();
    Object.entries(day || {}).forEach(([columnId, names]) => {
      if (!Array.isArray(names)) return;
      const campus = campusOfColumn(columnId);
      if (campus === "west") names.forEach((person) => westPeople.add(person));
      else if (campus === "east") names.forEach((person) => eastPeople.add(person));
    });
    westPeople.forEach((person) => {
      const entry = counts.get(person);
      if (entry) entry.west += 1;
    });
    eastPeople.forEach((person) => {
      const entry = counts.get(person);
      if (entry) entry.east += 1;
    });
  });
  return counts;
}

function renderCampusStatsChart() {
  const host = document.querySelector("#campus-chart");
  if (!host || !window.Highcharts) return;
  const counts = campusCountsByPerson();
  const groupBoundaries = people
    .map((person, index) => (index > 0 && groupByPerson.get(person) !== groupByPerson.get(people[index - 1])
      ? index - 0.5
      : null))
    .filter((value) => value !== null);
  if (campusStatsChart && campusStatsChart.series.length === campusChartSeries.length) {
    campusChartSeries.forEach(([seriesId], index) => {
      campusStatsChart.series[index].setData(people.map((person) => counts.get(person)[seriesId]), false);
    });
    campusStatsChart.redraw();
    return;
  }
  if (campusStatsChart) {
    campusStatsChart.destroy();
    campusStatsChart = null;
  }
  campusStatsChart = window.Highcharts.chart(host, {
    chart: { type: "column", backgroundColor: "transparent", spacing: [10, 6, 4, 6] },
    title: { text: undefined },
    accessibility: { enabled: false },
    credits: { enabled: false },
    legend: { align: "right", verticalAlign: "top", itemStyle: { fontSize: "9.5px", fontWeight: "700" } },
    xAxis: {
      categories: people,
      labels: { rotation: -60, style: { fontSize: "9px", color: "#26384f" } },
      lineColor: "#dce4ed",
      tickLength: 0,
      plotLines: groupBoundaries.map((value) => ({ value, color: "#c9d6e4", width: 1, dashStyle: "Dash" })),
    },
    yAxis: {
      min: 0,
      allowDecimals: false,
      title: { text: "天数", style: { fontSize: "9.5px", color: "#667085" } },
      gridLineColor: "#eef2f7",
      stackLabels: { enabled: true, style: { fontSize: "9px", fontWeight: "800", color: "#0b2440", textOutline: "none" } },
    },
    tooltip: {
      shared: false,
      style: { fontSize: "10px" },
      formatter() {
        const dot = `<span style="color:${this.series.color}">●</span>`;
        const total = Number.isFinite(this.total) ? `（合计：${this.total}天）` : "";
        return `${statsTooltipTitle(this.x, people)}<br>${dot} ${this.series.name}：<b>${this.y}天</b>${total}`;
      },
    },
    plotOptions: {
      column: {
        stacking: "normal",
        borderWidth: 0,
        maxPointWidth: 21,
        animation: false,
        stickyTracking: false,
        states: {
          hover: {
            brightness: 0.08,
            borderColor: "#0b2440",
            borderWidth: 1.5,
          },
          inactive: {
            opacity: 0.28,
          },
        },
        dataLabels: {
          enabled: true,
          style: { fontSize: "9px", fontWeight: "700", textOutline: "none" },
          formatter() {
            return this.y ? this.y : null;
          },
        },
      },
    },
    series: campusChartSeries.map(([seriesId, name, color]) => ({
      name,
      color,
      data: people.map((person) => counts.get(person)[seriesId]),
    })),
  });
}

function formatPeriod(periodKey) {
  return periodMonthKey(periodKey) || Object.keys(schedule || {}).sort()[0]?.slice(0, 7) || "2026-10";
}

function updatePeriodDisplay(periodKey = currentPeriodKey) {
  const label = document.querySelector("#period-label");
  if (label) label.textContent = formatPeriod(periodKey);
  updatePeriodNav(periodKey);
}

function knownPeriodKeys() {
  return [...new Set(versions.map((item) => item.periodKey).filter(Boolean))].sort();
}

function updatePeriodNav(periodKey = currentPeriodKey) {
  const keys = knownPeriodKeys();
  const index = keys.indexOf(periodKey);
  const previous = document.querySelector("#previous-period-button");
  const next = document.querySelector("#next-period-button");
  const canCreateNext = canEdit && index >= 0 && index === keys.length - 1;
  if (previous) previous.disabled = index <= 0;
  if (next) {
    next.disabled = index < 0 || (index >= keys.length - 1 && !canCreateNext);
    next.classList.toggle("is-create", canCreateNext);
    next.textContent = canCreateNext ? "+" : "›";
    next.title = canCreateNext ? "新建下一周期" : "";
    next.setAttribute("aria-label", canCreateNext ? "新建下一周期" : "下一个排班周期");
  }
}

function periodMonthKey(periodKey) {
  const dates = String(periodKey || "").split("_").filter((part) => /^\d{4}-\d{2}-\d{2}$/.test(part));
  if (dates.length < 2) return "";
  const counts = new Map();
  const cursor = new Date(`${dates[0]}T00:00:00`);
  const last = new Date(`${dates[1]}T00:00:00`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(last.getTime()) || cursor > last) return "";
  while (cursor <= last) {
    const month = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}`;
    counts.set(month, (counts.get(month) || 0) + 1);
    cursor.setDate(cursor.getDate() + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0][0];
}

function periodMonth(periodKey) {
  const key = periodMonthKey(periodKey);
  return key ? String(Number(key.slice(5))) : "";
}

function requestedPeriodToken() {
  const query = new URLSearchParams(window.location.search).get("period");
  if (query) return query;
  const match = window.location.pathname.match(/\/schedule\d*\/(0?[1-9]|1[0-2])\/?$/);
  return match ? String(Number(match[1])) : "";
}

function versionMatchesRequest(item, token) {
  if (!token) return false;
  if (item.periodKey === token || item.periodKey.startsWith(`${token}_`) || item.periodKey.startsWith(token)) return true;
  return /^\d{1,2}$/.test(token) && periodMonth(item.periodKey) === token;
}

function scheduleVersionUrl(periodKey) {
  return new URL(periodMonth(periodKey), document.baseURI);
}

function rememberPeriodInUrl(periodKey) {
  const month = periodMonth(periodKey);
  if (!month) return;
  const url = scheduleVersionUrl(periodKey);
  if (currentVersion?.id && new URLSearchParams(window.location.search).has("version")) {
    url.searchParams.set("version", currentVersion.id);
  }
  if (window.location.pathname === url.pathname && window.location.search === url.search) return;
  window.history.replaceState(null, "", url);
}

async function switchPeriod(step) {
  const keys = knownPeriodKeys();
  const target = keys[keys.indexOf(currentPeriodKey) + step];
  if (!target && step > 0 && canEdit && currentPeriodKey === keys.at(-1)) {
    openNewPeriodDialog();
    return;
  }
  const meta = target && versions.find((item) => item.periodKey === target);
  if (!meta) return;
  try {
    await loadVersion(meta.id);
  } catch (error) {
    document.querySelector("#loading-screen").textContent = error.message;
  }
}

// 每周按周四所在月份归属；从上一周期结束后的周一开始，默认取同一月份的连续周数。
function nextPeriodPlan(periodKey) {
  const end = String(periodKey || "").split("_")[1];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(end)) return null;
  let start = dateKeyPlusDay(end, 1);
  while (new Date(`${start}T00:00:00`).getDay() !== 1) start = dateKeyPlusDay(start, 1);
  const thursdayMonth = (week) => dateKeyPlusDay(start, week * 7 + 3).slice(0, 7);
  let weeks = 0;
  while (weeks < 5 && thursdayMonth(weeks) === thursdayMonth(0)) weeks += 1;
  return { start, defaultWeeks: Math.min(5, Math.max(4, weeks)) };
}

// 同周期还有版本时取其最新版；否则取开始日期最接近的周期，距离相同取较早的周期。
function nearestPeriodVersion(periodKey) {
  const start = new Date(`${String(periodKey || "").slice(0, 10)}T00:00:00`).getTime();
  const distance = (key) => new Date(`${key.slice(0, 10)}T00:00:00`).getTime() - start;
  const target = knownPeriodKeys().includes(periodKey) ? periodKey : knownPeriodKeys()
    .sort((left, right) => Math.abs(distance(left)) - Math.abs(distance(right)) || distance(left) - distance(right))[0];
  return versions
    .filter((item) => item.periodKey === target)
    .sort((left, right) => versionNumberOf(right) - versionNumberOf(left))[0] || versions[0];
}

function periodKeyFrom(start, weeks) {
  return `${start}_${dateKeyPlusDay(start, weeks * 7 - 1)}`;
}

async function createNextPeriod(periodKey) {
  if (!canEdit && !(await enterEditorMode())) return false;
  await ScheduleApi.ensureAccess();
  const cloudVersions = await fetchCloudVersions();
  const existing = cloudVersions.find((item) => item.periodKey === periodKey);
  if (existing) {
    if (!versions.some((item) => item.id === existing.id)) versions = [existing, ...versions];
    await loadVersion(existing.id);
    return true;
  }
  const [start, end] = periodKey.split("_");
  const blank = {};
  for (let dateKey = start; dateKey <= end; dateKey = dateKeyPlusDay(dateKey, 1)) blank[dateKey] = {};
  const payload = {
    version: Math.max(29, ...[...versions, ...cloudVersions].map(versionNumberOf)) + 1,
    label: `${periodMonth(periodKey)}月第1版`,
    status: "云端保存",
    periodKey,
    savedAt: new Date().toISOString(),
    ...(ultrasoundSupervisionEnabled ? { ultrasoundSupervision: { enabled: true } } : {}),
    preferences: fixedAnnotationsForDates(Object.keys(blank)),
    schedule: blank,
  };
  const result = await ScheduleApi.createVersion(payload);
  const meta = makeCloudMeta(result.version, result.version.payload || payload);
  meta.revision = Number(result.version.revision || 0);
  versions = [meta, ...versions];
  await loadVersion(meta.id);
  tableStatus = `已新建${meta.label}（空白排班）`;
  renderTable();
  return true;
}

function openNewPeriodDialog() {
  const plan = nextPeriodPlan(currentPeriodKey);
  if (!plan) return;
  const overlay = document.createElement("div");
  overlay.className = "calendar-dialog-overlay";
  const panel = document.createElement("section");
  panel.className = "calendar-dialog";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-labelledby", "newPeriodDialogTitle");
  panel.innerHTML = `
    <h2 id="newPeriodDialogTitle">新建下一周期</h2>
    <form>
      <label for="new-period-weeks">周期长度</label>
      <select id="new-period-weeks">
        <option value="4">4周</option>
        <option value="5">5周</option>
      </select>
      <p class="dialog-note" data-new-period-summary></p>
      <div class="calendar-dialog-actions">
        <button type="button" data-new-period-cancel>取消</button>
        <button type="submit" class="primary">新建空白排班</button>
      </div>
    </form>`;
  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  document.body.classList.add("calendar-dialog-open");
  const select = panel.querySelector("select");
  const summary = panel.querySelector("[data-new-period-summary]");
  const submit = panel.querySelector("button[type=submit]");
  select.value = String(plan.defaultWeeks);
  const describe = () => {
    const periodKey = periodKeyFrom(plan.start, Number(select.value));
    const [start, end] = periodKey.split("_");
    summary.textContent = `${start} 至 ${end}`;
  };
  describe();
  select.addEventListener("change", describe);
  const cleanup = () => {
    document.removeEventListener("keydown", handleKeydown);
    document.body.classList.remove("calendar-dialog-open");
    overlay.remove();
  };
  const handleKeydown = (event) => {
    if (event.key === "Escape" && !submit.disabled) cleanup();
  };
  panel.querySelector("form").addEventListener("submit", async (event) => {
    event.preventDefault();
    submit.disabled = true;
    submit.textContent = "新建中…";
    try {
      if (await createNextPeriod(periodKeyFrom(plan.start, Number(select.value)))) cleanup();
      else {
        submit.disabled = false;
        submit.textContent = "新建空白排班";
      }
    } catch (error) {
      summary.textContent = `新建失败：${error.message || "云端不可用"}`;
      submit.disabled = false;
      submit.textContent = "新建空白排班";
    }
  });
  panel.querySelector("[data-new-period-cancel]").addEventListener("click", () => {
    if (!submit.disabled) cleanup();
  });
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay && !submit.disabled) cleanup();
  });
  document.addEventListener("keydown", handleKeydown);
}

function cloneData(value) {
  return JSON.parse(JSON.stringify(value));
}

const undoStack = [];
const redoStack = [];
const undoLimit = 40;
let undoOwner = null;

function captureScheduleSnapshot() {
  return { schedule: cloneData(schedule), preferences: cloneData(preferences), manualPreferences: cloneData(manualPreferences), cellOrders: cloneData(cellOrders) };
}

function updateUndoButtons() {
  const account = canEdit ? (globalThis.ScheduleApi?.currentAccount?.() || "") : "";
  if (undoOwner !== null && account !== undoOwner) {
    undoStack.length = 0;
    redoStack.length = 0;
  }
  undoOwner = account;
  if (removedShiftEntry && removedShiftEntry !== undoStack.at(-1)) hideShiftNotice();
  const undoButton = document.querySelector("#undo-button");
  const redoButton = document.querySelector("#redo-button");
  if (undoButton) undoButton.disabled = !canEdit || !undoStack.length;
  if (redoButton) redoButton.disabled = !canEdit || !redoStack.length;
}

function clearUndoHistory() {
  undoStack.length = 0;
  redoStack.length = 0;
  updateUndoButtons();
}

function historyDiff(fromSnapshot, toSnapshot) {
  return {
    schedule: Object.fromEntries(changedScheduleCells(fromSnapshot.schedule, toSnapshot.schedule)),
    preferences: Object.fromEntries(changedPreferenceEntries(fromSnapshot.preferences, toSnapshot.preferences)),
    manualPreferences: Object.fromEntries(changedPreferenceEntries(fromSnapshot.manualPreferences, toSnapshot.manualPreferences)),
    cellOrders: Object.fromEntries(changedPreferenceEntries(fromSnapshot.cellOrders, toSnapshot.cellOrders)),
  };
}

function commitUndo(beforeSnapshot) {
  if (!beforeSnapshot || !canEdit) return;
  const afterSnapshot = captureScheduleSnapshot();
  const redo = historyDiff(beforeSnapshot, afterSnapshot);
  if (!Object.keys(redo.schedule).length && !Object.keys(redo.preferences).length && !Object.keys(redo.manualPreferences).length && !Object.keys(redo.cellOrders).length) return;
  const entry = { undo: historyDiff(afterSnapshot, beforeSnapshot), redo };
  undoStack.push(entry);
  if (undoStack.length > undoLimit) undoStack.shift();
  redoStack.length = 0;
  updateUndoButtons();
  return entry;
}

function scheduleCellNow(key) {
  const splitAt = key.indexOf("::");
  const dateKey = key.slice(0, splitAt);
  const columnId = key.slice(splitAt + 2);
  return (schedule[dateKey]?.[columnId] || []).join("\0");
}

function applyOwnedChange(nextValues, expectedValues) {
  const scheduleDiff = new Map();
  const preferenceDiff = new Map();
  const manualDiff = new Map();
  let applied = 0;
  let skipped = 0;
  Object.entries(nextValues.schedule || {}).forEach(([key, value]) => {
    if (scheduleCellNow(key) !== (expectedValues.schedule?.[key] ?? "")) {
      skipped += 1;
      return;
    }
    scheduleDiff.set(key, value);
    applied += 1;
  });
  Object.entries(nextValues.preferences || {}).forEach(([key, value]) => {
    if ((preferences[key] || "") !== (expectedValues.preferences?.[key] ?? "")) {
      skipped += 1;
      return;
    }
    preferenceDiff.set(key, value);
    applied += 1;
  });
  if (scheduleDiff.size) {
    applyScheduleCellDiff(schedule, scheduleDiff);
    normalizeNightRosters();
  }
  Object.entries(nextValues.manualPreferences || {}).forEach(([key, value]) => {
    if ((manualPreferences[key] || '') !== (expectedValues.manualPreferences?.[key] ?? '')) { skipped += 1; return; }
    manualDiff.set(key, value);
    applied += 1;
  });
  if (manualDiff.size) {
    applyPreferenceDiff(manualPreferences, manualDiff);
    if (currentPeriodKey) manualAnnotationsByPeriod.set(currentPeriodKey, cloneData(manualPreferences));
  }
  if (preferenceDiff.size) {
    applyPreferenceDiff(preferences, preferenceDiff);
    if (currentPeriodKey) annotationsByPeriod.set(currentPeriodKey, cloneData(preferences));
  }
  const orderDiff = new Map();
  Object.entries(nextValues.cellOrders || {}).forEach(([key, value]) => {
    if ((cellOrders[key] || "") !== (expectedValues.cellOrders?.[key] ?? "")) { skipped += 1; return; }
    orderDiff.set(key, value);
    applied += 1;
  });
  applyPreferenceDiff(cellOrders, orderDiff);
  return { applied, skipped, schedule: scheduleDiff.size > 0 || orderDiff.size > 0, preferences: preferenceDiff.size > 0 || manualDiff.size > 0 };
}

function finishHistoryChange(result, notice) {
  tableMoveSource = null;
  heatmapSwapSource = null;
  const text = result.applied ? notice : "这些修改已被其他账号改过";
  tableStatus = text;
  heatmapSwapStatus = text;
  annotationStatus = text;
  renderTable();
  renderHeatmap();
  refreshLiveCharts();
  updateAnnotationToolbar();
  updateUndoButtons();
  if (!result.applied) return;
  if (result.preferences) queueAnnotationSave();
  if (result.schedule) queueSilentScheduleSave(text);
}

function undoScheduleEdit() {
  if (!canEdit || !undoStack.length) return;
  const entry = undoStack.pop();
  const result = applyOwnedChange(entry.undo, entry.redo);
  redoStack.push(entry);
  finishHistoryChange(result, "已撤回本账号的修改");
}

function redoScheduleEdit() {
  if (!canEdit || !redoStack.length) return;
  const entry = redoStack.pop();
  const result = applyOwnedChange(entry.redo, entry.undo);
  undoStack.push(entry);
  finishHistoryChange(result, "已恢复本账号的修改");
}


function versionNumberOf(item) {
  return item?.versionNumber
    || Number(String(item?.label || "").match(/第(\d+)版/)?.[1])
    || 0;
}

function nextScheduleLabel(existingVersions, periodKey) {
  const month = Number(String(formatPeriod(periodKey) || "2026-10").slice(5, 7));
  const pattern = new RegExp(`^${month}月第(\\d+)版$`);
  const next = existingVersions.reduce((max, item) => {
    const match = String(item?.label || "").match(pattern);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0) + 1;
  return `${month}月第${next}版`;
}

async function publishLocalSchedule() {
  if (currentVersion?.cloud && currentVersion?.id) return false;
  const periodKey = currentPeriodKey;
  const cloudVersions = await fetchCloudVersions().catch(() => []);
  const existing = cloudVersions
    .filter((item) => item.periodKey === periodKey)
    .sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")))[0];
  if (existing) {
    const result = await ScheduleApi.getVersion(existing.id);
    const meta = makeCloudMeta(result.version, result.version.payload);
    meta.revision = Number(result.version.revision || 0);
    versions = [meta, ...versions.filter((item) => item.id !== "local-20261102" && item.id !== meta.id)];
    currentVersion = meta;
    syncedRevision = meta.revision;
    renderVersionOptions(meta.id);
    return false;
  }
  const versionNumber = Math.max(29, currentVersion?.versionNumber || 0, ...[...versions, ...cloudVersions].map(versionNumberOf)) + 1;
  const label = nextScheduleLabel([...versions, ...cloudVersions], periodKey);
  const payload = currentPayload(versionNumber, label);
  payload.status = "云端保存";
  const cloudResult = await ScheduleApi.createVersion(payload);
  const cloudVersion = cloudResult.version;
  const cloudPayload = cloudVersion.payload || payload;
  const meta = makeCloudMeta(cloudVersion, cloudPayload);
  meta.revision = Number(cloudVersion.revision || 0);
  versions = [meta, ...versions.filter((item) => item.id !== "local-20261102" && item.id !== meta.id)];
  currentVersion = meta;
  currentPeriodKey = cloudPayload.periodKey || periodKey;
  syncedRevision = meta.revision;
  collabBase = {
    schedule: scheduleWithinPeriod(cloudPayload.schedule, currentPeriodKey),
    preferences: cloneData(cloudPayload.preferences || {}),
    manualPreferences: cloneData(manualPreferences),
    cellOrders: cloneData(cloudPayload.cellOrders || {}),
  };
  renderVersionOptions(meta.id);
  updatePeriodDisplay(currentPeriodKey);
  return true;
}

function makeCloudMeta(version, payload = null) {
  return {
    id: version.id,
    label: version.label,
    status: "云端",
    versionNumber: version.versionNumber,
    periodKey: version.periodKey,
    cloud: true,
    createdAt: version.createdAt,
    revision: Number(version.revision || 0),
    updatedAt: version.updatedAt || "",
    ...(payload ? { payload } : {}),
  };
}

async function fetchCloudVersions() {
  if (!globalThis.ScheduleApi) throw new Error("排班云端接口未加载");
  const result = await ScheduleApi.listVersions();
  return (result.versions || []).map((item) => makeCloudMeta(item));
}

function currentPayload(versionNumber, label) {
  const dates = Object.keys(schedule).sort();
  const [start, end] = String(currentPeriodKey || "").split("_");
  const savedSchedule = cloneData(schedule);
  // Keep legacy rows outside the visible period intact when saving an existing version.
  for (const [date, row] of Object.entries(currentVersion?.payload?.schedule || {})) {
    if (start && end && (date < start || date > end)) savedSchedule[date] = cloneData(row);
  }
  return {
    version: versionNumber,
    label,
    status: "云端保存",
    periodKey: currentPeriodKey || `${dates[0]}_${dates.at(-1)}`,
    savedAt: new Date().toISOString(),
    ...(ultrasoundSupervisionEnabled ? { ultrasoundSupervision: { enabled: true } } : {}),
    ...(currentVersion?.payload?.closures ? { closures: cloneData(currentVersion.payload.closures) } : {}),
    ...(currentVersion?.payload?.seniorNightRotation ? { seniorNightRotation: true } : {}),
    ...(Object.keys(cellOrders).length ? { cellOrders: cloneData(cellOrders) } : {}),
    preferences: cloneData(preferences),
    schedule: savedSchedule,
  };
}

function renderVersionOptions(selectedId) {
  const select = document.querySelector("#version-select");
  const periodKey = versions.find((item) => item.id === selectedId)?.periodKey || currentPeriodKey;
  const periodVersions = versions.filter((item) => (!periodKey || item.periodKey === periodKey) && item.cloud);
  const options = periodVersions.map((item) => new Option(item.label, item.id));
  select.replaceChildren(...options);
  if (selectedId) select.value = selectedId;
  updatePeriodNav(periodKey);
}

async function saveAsNewVersion() {
  const button = document.querySelector("#save-version-button");
  const originalText = button?.textContent || "保存为新版本";
  try {
    if (button) {
      button.disabled = true;
      button.textContent = "保存中…";
    }
    if (!canEdit && !(await enterEditorMode())) return;
    if (!globalThis.ScheduleApi) throw new Error("排班云端接口未加载");
    await ScheduleApi.ensureAccess();
    let cloudVersions = [];
    try { cloudVersions = await fetchCloudVersions(); } catch { cloudVersions = []; }
    const versionNumbers = [
      ...versions.map((item) => versionNumberOf(item)),
      ...cloudVersions.map((item) => versionNumberOf(item)),
      currentVersion?.versionNumber || 0,
    ];
    const nextVersionNumber = Math.max(29, ...versionNumbers) + 1;
    const defaultLabel = nextScheduleLabel([...versions, ...cloudVersions], currentPeriodKey);
    const enteredLabel = await window.ScheduleDialog.ask({ title: "版本名称", value: defaultLabel, accept: "保存" });
    if (enteredLabel === null) return;
    const label = enteredLabel.trim() || defaultLabel;
    if (label.length > 60 || /[\u0000-\u001f\u007f]/.test(label)) {
      throw new Error("版本名称需为1至60字，且不能换行");
    }
    const payload = currentPayload(nextVersionNumber, label);
    payload.status = "云端保存";
    const cloudResult = await ScheduleApi.createVersion(payload);
    const cloudVersion = cloudResult.version;
    const cloudPayload = cloudVersion.payload || payload;
    const meta = makeCloudMeta(cloudVersion, cloudPayload);
    const knownVersions = new Map([...versions, ...cloudVersions].map((item) => [item.id, item]));
    knownVersions.set(meta.id, meta);
    versions = [...knownVersions.values()].sort((left, right) => versionNumberOf(right) - versionNumberOf(left));
    currentVersion = meta;
    currentPeriodKey = cloudPayload.periodKey || payload.periodKey;
    meta.revision = Number(cloudVersion.revision || 1);
    rememberCollabBase(meta.revision, syncedAnnotationAt);
    clearUndoHistory();
    renderVersionOptions(meta.id);
    updatePeriodDisplay(currentPeriodKey);
    tableStatus = `已另存为${cloudVersion.label}`;
    annotationStatus = tableStatus;
    updateAnnotationToolbar();
    renderTable();
    renderHeatmap();
  } catch (error) {
    tableStatus = error.message === "已取消设备配对"
      ? "已取消管理员登录，本次未保存"
      : `保存失败：${error.message || "云端不可用"}`;
    renderTable();
  } finally {
    if (button) {
      button.disabled = !canEdit;
      button.textContent = originalText;
    }
  }
}

const lastScheduleViewKey = "schedule:last-view:v1";

function mergeCloudVersions(cloudVersions) {
  const previousById = new Map(versions.map((item) => [item.id, item]));
  return cloudVersions.map((meta) => {
    const prev = previousById.get(meta.id);
    const source = prev?.payload ? prev : null;
    if (!source) return meta;
    const sameRevision = meta.revision > 0 && Number(source.revision || 0) === meta.revision;
    const sameUpdatedAt = !meta.revision && Boolean(meta.updatedAt) && meta.updatedAt === source.updatedAt;
    if (sameRevision || sameUpdatedAt) {
      return { ...meta, payload: cloneData(source.payload) };
    }
    return meta;
  });
}

async function fetchVersionPayload(meta, preloaded = null) {
  if (!meta) throw new Error("未找到排班版本");
  if (meta.payload) return cloneData(meta.payload);
  if (!meta.cloud) throw new Error("仅支持加载云端排班版本");
  if (!globalThis.ScheduleApi) throw new Error("排班云端接口未加载");
  let request = inFlightVersionFetches.get(meta.id);
  if (!request) {
    request = (async () => {
      const result = await preloaded?.version || await ScheduleApi.getVersion(meta.id);
      if (!result?.version?.payload) throw new Error("读取云端排班详情失败");
      return result.version;
    })();
    inFlightVersionFetches.set(meta.id, request);
    const finishRequest = () => {
      if (inFlightVersionFetches.get(meta.id) === request) inFlightVersionFetches.delete(meta.id);
    };
    request.then(finishRequest, finishRequest);
  }
  const versionData = await request;
  const payload = cloneData(versionData.payload);
  meta.payload = payload;
  meta.versionNumber = versionData.versionNumber;
  meta.periodKey = versionData.periodKey;
  meta.revision = Number(versionData.revision || 0);
  if (versionData.updatedAt) meta.updatedAt = versionData.updatedAt;
  return cloneData(payload);
}

async function preloadPeriodVersions(periodKey) {
  if (!periodKey || !globalThis.ScheduleApi) return;
  const targets = versions.filter((item) => item.cloud && item.periodKey === periodKey && !item.payload);
  if (!targets.length) return;
  let cursor = 0;
  const concurrency = Math.min(3, targets.length);
  const workers = Array.from({ length: concurrency }, async () => {
    while (cursor < targets.length) {
      const target = targets[cursor];
      cursor += 1;
      if (target.payload) continue;
      try {
        await fetchVersionPayload(target);
      } catch {
        // 后台预加载失败不影响当前页面。
      }
    }
  });
  await Promise.all(workers);
}

function preloadLastScheduleView(requestedPeriod) {
  let hint;
  try {
    hint = JSON.parse(sessionStorage.getItem(lastScheduleViewKey));
  } catch {
    return null;
  }
  const account = ScheduleApi.currentAccount();
  if (!account || hint?.account !== account
      || typeof hint.id !== "string" || typeof hint.periodKey !== "string"
      || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(hint.id)
      || !/^\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}$/.test(hint.periodKey)
      || (requestedPeriod && !versionMatchesRequest(hint, requestedPeriod))) return null;
  return {
    id: hint.id,
    periodKey: hint.periodKey,
    version: ScheduleApi.getVersion(hint.id).catch(() => null),
    marks: ScheduleApi.getAnnotations(annotationKeyFor(hint.periodKey)).catch(() => null),
    manual: ScheduleApi.getAnnotations(manualAnnotationVersionKey(hint.periodKey)).catch(() => null),
  };
}

function rememberLastScheduleView(id, periodKey) {
  const account = ScheduleApi.currentAccount();
  if (!account) return;
  try {
    sessionStorage.setItem(lastScheduleViewKey, JSON.stringify({ account, id, periodKey }));
  } catch {
    // 刷新预加载不影响正常读取排班。
  }
}

async function loadVersion(versionId, preloaded = null) {
  const revision = ++versionLoadRevision;
  const meta = versions.find((item) => item.id === versionId);
  if (!meta) throw new Error("未找到排班版本");
  const loading = document.querySelector("#loading-screen");
  const instantReady = Boolean(
    meta.payload
    && meta.periodKey
    && annotationsByPeriod.has(meta.periodKey)
    && manualAnnotationsByPeriod.has(meta.periodKey),
  );
  let loadingTimer = 0;
  if (!instantReady) {
    loading.textContent = `正在载入${meta.label}…`;
    loadingTimer = window.setTimeout(() => {
      if (revision === versionLoadRevision) loading.classList.remove("is-hidden");
    }, 120);
  }
  const payload = meta.payload
    ? cloneData(meta.payload)
    : await fetchVersionPayload(meta, preloaded);
  if (revision !== versionLoadRevision) return;
  const periodKey = payload.periodKey || meta.periodKey || "";
  const periodPreload = preloaded?.periodKey === periodKey ? preloaded : null;
  const cachedPreferences = annotationsByPeriod.get(periodKey);
  const cachedManual = manualAnnotationsByPeriod.get(periodKey);
  const cachedBoundary = boundaryByPeriod.get(periodKey);
  let preferenceError = false;
  let effectiveMarks;
  let manualMarks;
  if (cachedPreferences && cachedManual && !manualAnnotationSourceErrors.has(periodKey)) {
    effectiveMarks = cloneData(cachedPreferences);
    manualMarks = cloneData(cachedManual);
  } else {
    const storedPreferences = cachedPreferences
      ? Promise.resolve(cachedPreferences)
      : (async () => await periodPreload?.marks || await ScheduleApi.getAnnotations(annotationKeyFor(periodKey)))().then(result =>
          result.found ? result.annotations?.preferences || {} : payload.preferences || {}
        ).catch(() => {
          preferenceError = true;
          return payload.preferences || {};
        });
    [effectiveMarks, manualMarks] = await Promise.all([
      storedPreferences,
      fetchManualPreferences(periodKey, storedPreferences, false, periodPreload?.manual),
    ]);
  }
  if (revision !== versionLoadRevision) return;
  const boundaryResult = cachedBoundary ? null : loadPeriodBoundary(periodKey);
  schedule = migrateEastColumns(scheduleWithinPeriod(payload.schedule, periodKey), payload.campuses);
  cellOrders = cloneData(payload.cellOrders || {});
  normalizeNightRosters();
  ultrasoundSupervisionEnabled = Boolean(payload.ultrasoundSupervision?.enabled);
  applyUltrasoundAllocation();
  currentVersion = meta;
  currentPeriodKey = periodKey;
  applyRoster(latestRoster, periodKey);
  document.querySelector("#role-count").textContent = scheduleTableColumns().length;
  preferences = cloneData(effectiveMarks);
  manualPreferences = manualMarks;
  annotationsByPeriod.set(periodKey, cloneData(preferences));
  manualAnnotationsByPeriod.set(periodKey, cloneData(manualPreferences));
  annotationStatus = preferenceError ? "云端标注暂时无法读取，当前显示版本内已有标注" : "";
  boundaryStaffByDate = cachedBoundary ? cloneData(cachedBoundary.staff) : {};
  boundaryNeutralByDate = cachedBoundary ? cloneData(cachedBoundary.neutral) : {};
  boundaryNightByDate = cachedBoundary ? cloneData(cachedBoundary.night) : {};
  tableMoveSource = null;
  tableStatus = "";
  heatmapSwapSource = null;
  heatmapSwapStatus = "";
  updatePeriodDisplay(payload.periodKey || currentPeriodKey);
  document.querySelector("#day-count").textContent = Object.keys(schedule).length;
  renderVersionOptions(meta.id);
  rememberPeriodInUrl(currentPeriodKey);
  rememberLastScheduleView(meta.id, periodKey);
  clearUndoHistory();
  renderTable();
  updateAnnotationToolbar();
  rememberCollabBase(Number(meta.revision || 0), syncedAnnotationAt);
  window.clearTimeout(loadingTimer);
  loading.classList.add("is-hidden");
  let chartsRendered = false;
  if (boundaryResult) {
    void boundaryResult.then((boundary) => {
      if (revision !== versionLoadRevision) return;
      boundaryStaffByDate = boundary.staff;
      boundaryNeutralByDate = boundary.neutral;
      boundaryNightByDate = boundary.night;
      if (chartsRendered) renderHeatmap();
    });
  }
  const renderCharts = () => {
    if (revision !== versionLoadRevision) return;
    renderHeatmap();
    refreshLiveCharts();
    void loadEchoHistory(periodKey);
    chartsRendered = true;
    window.dispatchEvent(new Event("schedule-table-ready"));
    void preloadPeriodVersions(periodKey);
  };
  if (instantReady) {
    window.requestAnimationFrame(renderCharts);
  } else {
    window.requestAnimationFrame(() => window.setTimeout(renderCharts, 0));
  }
}

function clearLegacyLocalScheduleData() {
  for (const key of LEGACY_LOCAL_DATA_KEYS) localStorage.removeItem(key);
  // 清理历史本地备份键
  for (const key of Object.keys(localStorage)) {
    if (/^department-schedule\.(local-versions|local-draft)/.test(key)) {
      localStorage.removeItem(key);
    }
  }
}

function hasPendingLocalSync() {
  return Boolean(scheduleSaveTimer || scheduleSaving || annotationSaveTimer || annotationSyncing);
}

function startCollabPolling() {
  window.clearInterval(collabTimer);
  const tick = () => {
    syncLiveCollab();
  };
  collabTimer = window.setInterval(tick, 2500);
}

async function syncLiveCollab() {
  if (!currentVersion?.cloud || !currentVersion?.id || !globalThis.ScheduleApi) return;
  if (collabApplying || collabInFlight || tableDragActive || document.hidden || hasPendingLocalSync()) return;
  const annotationKey = annotationVersionKey();
  collabInFlight = true;
  let snapshot;
  try {
    snapshot = canEdit && ScheduleApi.hasToken()
      ? await ScheduleApi.touchLive(currentVersion.id, annotationKey)
      : await ScheduleApi.liveStatus(currentVersion.id, annotationKey);
  } catch {
    return;
  } finally {
    collabInFlight = false;
  }
  renderPresence(snapshot.editors);
  const revision = Number(snapshot.revision || 0);
  const annotationAt = snapshot.annotationUpdatedAt || "";
  if (revision === syncedRevision && annotationAt === syncedAnnotationAt) return;
  if (!syncedRevision) {
    syncedRevision = revision;
    syncedAnnotationAt = annotationAt;
    return;
  }
  if (hasPendingLocalSync() || tableDragActive) return;
  const versionId = currentVersion.id;
  collabApplying = true;
  try {
    const [result, annotation] = await Promise.all([
      ScheduleApi.getVersion(versionId),
      ScheduleApi.getAnnotations(annotationKey).catch(() => null),
    ]);
    if (currentVersion?.id !== versionId || hasPendingLocalSync() || tableDragActive) return;
    const remoteSchedule = migrateEastColumns(scheduleWithinPeriod(result.version.payload?.schedule, currentPeriodKey), result.version.payload?.campuses);
    const remotePreferences = annotation?.found
      ? (annotation.annotations?.preferences || {})
      : (result.version.payload?.preferences || {});
    const remoteManualPreferences = await fetchManualPreferences(currentPeriodKey, remotePreferences, true);
    if (currentVersion?.id !== versionId || hasPendingLocalSync() || tableDragActive) return;
    const keptLocal = rebaseOntoRemote(remoteSchedule, remotePreferences, remoteManualPreferences, result.version.payload?.cellOrders);
    syncedRevision = Number(result.version.revision || revision);
    syncedAnnotationAt = annotation?.annotations?.updatedAt || annotationAt;
    currentVersion.payload = cloneData(result.version.payload);
    currentVersion.revision = syncedRevision;
    if (!keptLocal) {
      collabBase = { schedule: cloneData(schedule), preferences: cloneData(preferences), manualPreferences: cloneData(manualPreferences), cellOrders: cloneData(cellOrders) };
    }
    renderTable();
    renderHeatmap();
    queueLiveChartsRefresh();
    if (keptLocal && canEdit) queueSilentScheduleSave("正在合并其他人的修改…");
  } catch {
    // 下一轮继续拉取。
  } finally {
    collabApplying = false;
  }
}

function selectPreferredVersion(list, requestedVersion, requestedPeriod) {
  const periods = [...new Set(list.map((item) => item.periodKey).filter(Boolean))].sort();
  const latestPeriod = periods.at(-1);
  return (requestedVersion && list.find((item) => item.id === requestedVersion && (!requestedPeriod || versionMatchesRequest(item, requestedPeriod))))
    || (requestedPeriod && list.find((item) => versionMatchesRequest(item, requestedPeriod)))
    || list.find((item) => item.periodKey === latestPeriod)
    || list[0]
    || null;
}


async function init() {
  const loading = document.querySelector("#loading-screen");
  try {
    const requestedVersion = new URLSearchParams(window.location.search).get("version");
    const requestedPeriod = requestedPeriodToken();
    clearLegacyLocalScheduleData();
    if (!globalThis.ScheduleApi) throw new Error("排班云端接口未加载");

    loading.textContent = "正在从云端载入排班…";
    loading.classList.remove("is-hidden");
    await signInToSchedule();
    const preloaded = preloadLastScheduleView(requestedPeriod);
    const [rosterResult, cloudVersions] = await Promise.all([
      ScheduleApi.getRoster(),
      fetchCloudVersions(),
    ]);
    applyRoster(rosterResult.roster);
    versions = cloudVersions;
    if (!versions.length) throw new Error("云端暂无排班版本");
    document.querySelector("#people-count").textContent = people.length;
    document.querySelector("#role-count").textContent = scheduleTableColumns().length;
    const preferred = selectPreferredVersion(versions, requestedVersion, requestedPeriod);
    renderVersionOptions(preferred.id);
    await loadVersion(preferred.id, preloaded?.id === preferred.id ? preloaded : null);
    startCollabPolling();
  } catch (error) {
    loading.classList.remove("is-hidden");
    const gate = document.createElement("div");
    gate.className = "login-gate";
    gate.textContent = error.message === "已取消设备配对"
      ? "排班仅限登录后查看"
      : `${error.message || "云端排班不可用"}`;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.textContent = "登录";
    retry.addEventListener("click", init, { once: true });
    gate.append(retry);
    loading.replaceChildren(gate);
  }
}

const phoneLayout = window.matchMedia("(max-width: 780px)");
const personSearch = document.querySelector("#person-search");
const desktopPlaceholder = personSearch.placeholder;
function updateSearchHint() {
  personSearch.placeholder = phoneLayout.matches ? "搜索姓名、拼音或缩写" : desktopPlaceholder;
}
phoneLayout.addEventListener("change", updateSearchHint);
updateSearchHint();
document.querySelector("#mobile-tools").addEventListener("click", ({ currentTarget }) => {
  const expand = currentTarget.getAttribute("aria-expanded") !== "true";
  currentTarget.setAttribute("aria-expanded", String(expand));
  currentTarget.textContent = expand ? "收起" : "更多";
});
personSearch.addEventListener("input", (event) => {
  query = event.target.value.trim();
  renderTable();
  renderHeatmap();
  if (query) requestAnimationFrame(scrollToSearchMatch);
});
const scheduleTable = document.querySelector("#schedule-table");
const tableScroll = document.querySelector("#table-view .table-scroll");
const shiftTrash = document.querySelector("#shift-trash");
const shiftMenu = document.querySelector("#shift-menu");
const shiftNotice = document.querySelector("#shift-notice");
let menuShift = null;
let removedShiftEntry = null;
let shiftNoticeTimer = 0;
let shiftPress = null;
let longPressedChip = null;

function tableShift(chip) {
  const { person, date: dateKey, column: columnId } = chip.dataset;
  const cellColumnId = chip.closest("td[data-date]").dataset.column;
  const label = cellColumnId === coordinationColumnId ? "超声统筹" : columns.find(([id]) => id === columnId)?.[1];
  return { person, dateKey, columnId, cellColumnId, label, chip, versionId: currentVersion?.id };
}

function hideShiftNotice() {
  window.clearTimeout(shiftNoticeTimer);
  shiftNotice.hidden = true;
  removedShiftEntry = null;
}

function showShiftNotice({ person, dateKey, label }, entry) {
  hideShiftNotice();
  removedShiftEntry = entry;
  shiftNotice.querySelector("span").textContent = `已删除${person} ${dateLabel(dateKey).day}的${label}`;
  shiftNotice.hidden = false;
  shiftNoticeTimer = window.setTimeout(hideShiftNotice, 5000);
}

document.querySelector("#undo-remove-shift").addEventListener("click", () => {
  if (removedShiftEntry && removedShiftEntry === undoStack.at(-1)) undoScheduleEdit();
  hideShiftNotice();
});

function cancelShiftPress() {
  if (shiftPress) window.clearTimeout(shiftPress.timer);
  shiftPress = null;
}

function closeShiftMenu() {
  cancelShiftPress();
  menuShift = null;
  shiftMenu.hidden = true;
}

function openShiftMenu(chip, x, y) {
  if (!canEdit || !chip.isConnected || tableDragActive) return;
  cancelShiftPress();
  tableMoveSource = null;
  updateDropHighlights();
  menuShift = tableShift(chip);
  const { person, dateKey, label } = menuShift;
  shiftMenu.setAttribute("aria-label", `${person} ${dateLabel(dateKey).day} ${label}`);
  shiftMenu.hidden = false;
  shiftMenu.style.left = Math.max(8, Math.min(x + 6, innerWidth - shiftMenu.offsetWidth - 8)) + "px";
  const top = y + 8 + shiftMenu.offsetHeight <= innerHeight - 8 ? y + 8 : y - shiftMenu.offsetHeight - 8;
  shiftMenu.style.top = Math.max(8, top) + "px";
  document.querySelector("#remove-shift").focus({ preventScroll: true });
}

document.querySelector("#remove-shift").addEventListener("click", () => {
  const source = menuShift;
  closeShiftMenu();
  removeTableShift(source);
});
document.addEventListener("pointerdown", event => {
  longPressedChip = null;
  if (!shiftMenu.contains(event.target)) closeShiftMenu();
}, true);
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeShiftMenu();
});
window.addEventListener("scroll", closeShiftMenu, true);
window.addEventListener("resize", closeShiftMenu);
window.addEventListener("blur", closeShiftMenu);
scheduleTable.addEventListener("contextmenu", event => {
  const chip = event.target.closest(".person-chip");
  if (!chip || !canEdit) return;
  event.preventDefault();
  if (shiftPress || event.pointerType === "touch") longPressedChip = chip;
  openShiftMenu(chip, event.clientX, event.clientY);
});
scheduleTable.addEventListener("pointerdown", event => {
  const chip = event.target.closest(".person-chip");
  if (!canEdit || !chip || event.pointerType !== "touch" || !event.isPrimary) return;
  const { clientX: x, clientY: y } = event;
  shiftPress = { x, y, timer: window.setTimeout(() => {
    longPressedChip = chip;
    openShiftMenu(chip, x, y);
  }, 460) };
});
scheduleTable.addEventListener("pointermove", event => {
  if (shiftPress && Math.hypot(event.clientX - shiftPress.x, event.clientY - shiftPress.y) > 10) cancelShiftPress();
});
for (const type of ["pointerup", "pointercancel"]) scheduleTable.addEventListener(type, cancelShiftPress);
scheduleTable.addEventListener("click", event => {
  if (longPressedChip && longPressedChip.contains(event.target)) {
    event.stopImmediatePropagation();
    longPressedChip = null;
  }
}, true);

function hideShiftTrash() {
  shiftTrash.hidden = true;
  shiftTrash.classList.remove("is-over");
  tableDragActive = false;
}

shiftTrash.addEventListener("dragover", event => {
  if (!canEdit || !tableDragActive || !tableMoveSource) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  shiftTrash.classList.add("is-over");
  updateReorderHighlight();
  updateDropHighlights();
});
shiftTrash.addEventListener("dragleave", () => shiftTrash.classList.remove("is-over"));
shiftTrash.addEventListener("drop", event => {
  event.preventDefault();
  if (!canEdit || !tableDragActive || !tableMoveSource) return;
  const source = tableMoveSource;
  hideShiftTrash();
  removeTableShift(source);
});
document.querySelectorAll("[data-table-campus]").forEach((button) => {
  button.addEventListener("click", () => {
    tableCampus = button.dataset.tableCampus;
    extraTableColumnsExpanded = false;
    tableMoveSource = null;
    scheduleTable.dataset.campus = tableCampus;
    tableScroll.scrollLeft = 0;
    document.querySelectorAll("[data-table-campus]").forEach((item) => {
      item.setAttribute("aria-pressed", String(item.dataset.tableCampus === tableCampus));
    });
    renderTable();
  });
});
scheduleTable.addEventListener("click", (event) => {
  const title = event.target.closest(".campus-title.west-title, .campus-title.east-title");
  const columnHead = title ? null : event.target.closest("th.west-head, th.east-head");
  const target = title ? title.closest("[data-schedule-pane]") : columnHead;
  if (!target || !tableScroll) return;
  const frozenWidth = scheduleTable.querySelector('[data-schedule-pane="dates"]').offsetWidth;
  const visibleWidth = Math.max(0, tableScroll.clientWidth - frozenWidth);
  const targetRect = target.getBoundingClientRect();
  const scrollRect = tableScroll.getBoundingClientRect();
  const maxLeft = Math.max(0, tableScroll.scrollWidth - tableScroll.clientWidth);
  const centeredLeft = tableScroll.scrollLeft + (targetRect.left - scrollRect.left) - frozenWidth - (visibleWidth - targetRect.width) / 2;
  const nextLeft = Math.min(maxLeft, Math.max(0, centeredLeft));
  if (typeof tableScroll.scrollTo === "function") {
    tableScroll.scrollTo({ left: nextLeft, behavior: "smooth" });
  } else {
    tableScroll.scrollLeft = nextLeft;
  }
});
scheduleTable.addEventListener("click", (event) => {
  if (!event.target.closest(".extra-columns-toggle, .extra-toggle-cell, .extra-toggle-head")) return;
  extraTableColumnsExpanded = !extraTableColumnsExpanded;
  tableMoveSource = null;
  renderTable();
});
scheduleTable.addEventListener("dragstart", (event) => {
  if (!canEdit) {
    event.preventDefault();
    return;
  }
  const chip = event.target.closest(".person-chip");
  if (!chip) return;
  if (longPressedChip === chip) {
    event.preventDefault();
    return;
  }
  closeShiftMenu();
  tableDragActive = true;
  tableMoveSource = tableShift(chip);
  event.dataTransfer.effectAllowed = "move";
  const { person, dateKey, columnId, cellColumnId } = tableMoveSource;
  event.dataTransfer.setData("text/plain", JSON.stringify({ person, dateKey, columnId, cellColumnId }));
  requestAnimationFrame(() => {
    if (!tableDragActive) return;
    shiftTrash.style.top = Math.max(6, tableScroll.getBoundingClientRect().top - 46) + "px";
    shiftTrash.hidden = false;
    updateDropHighlights();
  });
});
scheduleTable.addEventListener("dragover", (event) => {
  if (!tableMoveSource) return;
  const cell = event.target.closest("td[data-date]");
  if (isSourceCell(tableMoveSource, cell)) {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    updateDropHighlights();
    updateReorderHighlight(reorderTarget(cell, tableMoveSource.person, event.clientX, event.clientY));
    return;
  }
  updateReorderHighlight();
  if (!cell) {
    updateDropHighlights();
    return;
  }
  updateDropHighlights(cell);
  if (!canMoveAssignment(tableMoveSource, cell.dataset.date, cell.dataset.column)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
});
scheduleTable.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget || !scheduleTable.contains(event.relatedTarget)) {
    updateReorderHighlight();
    updateDropHighlights();
  }
});
scheduleTable.addEventListener("drop", (event) => {
  hideShiftTrash();
  const cell = event.target.closest("td[data-date]");
  if (!cell) return;
  event.preventDefault();
  if (isSourceCell(tableMoveSource, cell)) {
    const target = reorderTarget(cell, tableMoveSource.person, event.clientX, event.clientY);
    updateReorderHighlight();
    if (target) reorderAssignment(tableMoveSource, target.chip.dataset.person, target.placeAfter);
    return;
  }
  moveAssignment(tableMoveSource, cell.dataset.date, cell.dataset.column);
});
scheduleTable.addEventListener("dragend", () => {
  hideShiftTrash();
  updateReorderHighlight();
  if (tableMoveSource) {
    tableMoveSource = null;
    updateDropHighlights();
  }
});
scheduleTable.addEventListener("click", (event) => {
  if (!canEdit) return;
  const chip = event.target.closest(".person-chip");
  if (chip) {
    event.stopPropagation();
    const nextSource = { person: chip.dataset.person, dateKey: chip.dataset.date, columnId: chip.dataset.column };
    tableMoveSource = tableMoveSource
      && tableMoveSource.person === nextSource.person
      && tableMoveSource.dateKey === nextSource.dateKey
      && tableMoveSource.columnId === nextSource.columnId
      ? null
      : nextSource;
    tableStatus = "";
    updateDropHighlights();
    updateTableStatus();
    return;
  }
  const cell = event.target.closest("td[data-date]");
  if (cell && canMoveAssignment(tableMoveSource, cell.dataset.date, cell.dataset.column)) {
    moveAssignment(tableMoveSource, cell.dataset.date, cell.dataset.column);
  }
});
document.querySelector("#export-button").addEventListener("click", exportExcel);
document.querySelector("#import-button").addEventListener("click", () => {
  document.querySelector("#import-file").click();
});
document.querySelector("#import-file").addEventListener("change", async (event) => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (file) await importExcelFile(file);
});
document.querySelector("#ics-export-button").addEventListener("click", openCalendarExportDialog);
document.querySelector("#save-version-button")?.addEventListener("click", saveAsNewVersion);
let trashedVersionsCache = null;
let trashPrefetch = null;

function renderRecycleList(items) {
  const list = document.querySelector("#recycle-list");
  const empty = document.querySelector("#recycle-empty");
  empty.hidden = items.length > 0;
  list.innerHTML = items.map((item) => `
    <li>
      <span>${String(item.label).replace(/[&<>"\x27]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "\x27": "&#39;" })[char])}</span>
      <div class="recycle-actions">
        <button class="secondary-button recycle-purge" type="button" data-purge="${item.id}">删除</button>
        <button class="secondary-button recycle-restore" type="button" data-restore="${item.id}">恢复</button>
      </div>
    </li>
  `).join("");
}

function resetRecyclePurge(button) {
  button.classList.remove("is-confirming");
  button.textContent = "删除";
  button.disabled = false;
}

function prefetchTrashedVersions() {
  if (globalThis.ScheduleApi?.currentAccount?.() !== "admin" || trashPrefetch) return trashPrefetch;
  trashPrefetch = globalThis.ScheduleApi.listTrashedVersions()
    .then((result) => {
      trashedVersionsCache = result.versions || [];
      return trashedVersionsCache;
    })
    .finally(() => {
      trashPrefetch = null;
    });
  return trashPrefetch;
}

async function openRecycleBin() {
  const overlay = document.querySelector("#recycle-overlay");
  const empty = document.querySelector("#recycle-empty");
  overlay.hidden = false;
  if (trashedVersionsCache) {
    renderRecycleList(trashedVersionsCache);
  } else {
    empty.hidden = false;
    empty.textContent = "正在读取…";
    document.querySelector("#recycle-list").innerHTML = "";
  }
  const items = await prefetchTrashedVersions();
  if (!overlay.hidden) renderRecycleList(items || []);
}

document.querySelector("#rename-version-button").addEventListener("click", async () => {
  const button = document.querySelector("#rename-version-button");
  if (globalThis.ScheduleApi?.currentAccount?.() !== "admin" || !currentVersion?.id) {
    tableStatus = "请先使用 admin 账号登录";
    renderTable();
    return;
  }
  const entered = await window.ScheduleDialog.ask({
    title: "修改版本名称",
    value: currentVersion.label || "",
    accept: "保存",
  });
  if (entered === null) return;
  const label = entered.trim();
  if (!label || label.length > 60 || /[\u0000-\u001f\u007f]/.test(label)) {
    tableStatus = "版本名称需为 1 至 60 个字符";
    renderTable();
    return;
  }
  if (label === currentVersion.label) return;
  const originalText = button.textContent;
  button.disabled = true;
  button.textContent = "保存中…";
  try {
    const result = await ScheduleApi.renameVersion(currentVersion.id, label);
    const updated = result?.version;
    const nextLabel = updated?.label || label;
    currentVersion.label = nextLabel;
    if (updated?.revision !== undefined) currentVersion.revision = Number(updated.revision);
    if (currentVersion.payload) currentVersion.payload.label = nextLabel;
    const item = versions.find((entry) => entry.id === currentVersion.id);
    if (item) {
      item.label = nextLabel;
      if (updated?.revision !== undefined) item.revision = Number(updated.revision);
      if (item.payload) item.payload.label = nextLabel;
    }
    renderVersionOptions(currentVersion.id);
    if (updated?.revision !== undefined) rememberCollabBase(Number(updated.revision), syncedAnnotationAt);
    tableStatus = `已重命名为「${nextLabel}」`;
    renderTable();
  } catch (error) {
    tableStatus = error.message || "修改版本名称失败";
    renderTable();
  } finally {
    button.disabled = false;
    button.textContent = originalText;
  }
});

document.querySelector("#delete-version-button").addEventListener("click", async (event) => {
  event.stopPropagation();
  const button = event.currentTarget;
  if (globalThis.ScheduleApi?.currentAccount?.() !== "admin" || !currentVersion?.id) {
    tableStatus = "请先使用 admin 账号登录";
    renderTable();
    return;
  }
  if (!button.classList.contains("is-confirming")) {
    button.classList.add("is-confirming");
    button.textContent = "确认删除？";
    return;
  }
  button.disabled = true;
  const label = currentVersion.label || "当前版本";
  const removedId = currentVersion.id;
  try {
    await globalThis.ScheduleApi.trashVersion(removedId);
    trashedVersionsCache = [
      { id: removedId, label },
      ...(trashedVersionsCache || []).filter((item) => item.id !== removedId),
    ];
    versions = mergeCloudVersions(await fetchCloudVersions());
    const fallback = nearestPeriodVersion(currentPeriodKey);
    renderVersionOptions(fallback?.id || "");
    if (fallback) await loadVersion(fallback.id);
    tableStatus = `已将${label}放入回收站`;
    renderTable();
  } catch (error) {
    tableStatus = error.message || "删除失败";
    renderTable();
  } finally {
    button.disabled = false;
    button.classList.remove("is-confirming");
    button.textContent = "删除此版本";
  }
});
document.addEventListener("click", (event) => {
  const button = document.querySelector("#delete-version-button");
  if (!button?.classList.contains("is-confirming")) return;
  if (event.target === button) return;
  button.classList.remove("is-confirming");
  button.textContent = "删除此版本";
});
document.addEventListener("click", (event) => {
  document.querySelectorAll("#recycle-list [data-purge].is-confirming").forEach((button) => {
    if (button === event.target || button.contains(event.target)) return;
    resetRecyclePurge(button);
  });
});
document.querySelector("#recycle-bin-button").addEventListener("click", () => {
  openRecycleBin().catch((error) => {
    tableStatus = error.message || "读取回收站失败";
    renderTable();
  });
});
document.querySelector("#recycle-overlay").addEventListener("click", (event) => {
  if (event.target.id === "recycle-overlay") event.currentTarget.hidden = true;
});
document.querySelector("#recycle-list").addEventListener("click", async (event) => {
  const purge = event.target.closest("[data-purge]");
  if (purge) {
    document.querySelectorAll("#recycle-list [data-purge].is-confirming").forEach((button) => {
      if (button !== purge) resetRecyclePurge(button);
    });
    if (!purge.classList.contains("is-confirming")) {
      purge.classList.add("is-confirming");
      purge.textContent = "确认删除？";
      return;
    }
    purge.disabled = true;
    const removedId = purge.dataset.purge;
    const label = trashedVersionsCache?.find((item) => item.id === removedId)?.label || "该版本";
    try {
      await globalThis.ScheduleApi.purgeVersion(removedId);
      trashedVersionsCache = (trashedVersionsCache || []).filter((item) => item.id !== removedId);
      renderRecycleList(trashedVersionsCache);
      tableStatus = `已从数据库删除${label}`;
      renderTable();
    } catch (error) {
      resetRecyclePurge(purge);
      tableStatus = error.message || "彻底删除失败";
      renderTable();
    }
    return;
  }
  const button = event.target.closest("[data-restore]");
  if (!button) return;
  button.disabled = true;
  try {
    const restored = await ScheduleApi.restoreVersion(button.dataset.restore);
    trashedVersionsCache = (trashedVersionsCache || []).filter((item) => item.id !== button.dataset.restore);
    document.querySelector("#recycle-overlay").hidden = true;
    versions = mergeCloudVersions(await fetchCloudVersions());
    const id = restored.version?.id;
    renderVersionOptions(id || versions[0]?.id || "");
    if (id) await loadVersion(id);
    tableStatus = `已恢复${restored.version?.label || "该版本"}`;
    renderTable();
  } catch (error) {
    button.disabled = false;
    tableStatus = error.message || "恢复失败";
    renderTable();
  }
});
document.querySelector("#access-mode-button").addEventListener("click", toggleAccessMode);
window.addEventListener("schedule-access-paired", (event) => {
  if (isAuthenticated) applyScheduleSession(event.detail);
});
document.querySelector("#previous-period-button").addEventListener("click", () => switchPeriod(-1));
document.querySelector("#next-period-button").addEventListener("click", () => switchPeriod(1));
document.querySelector("#version-select").addEventListener("change", async (event) => {
  const versionId = event.target.value;
  const deleteButton = document.querySelector("#delete-version-button");
  deleteButton.classList.remove("is-confirming");
  deleteButton.textContent = "删除此版本";
  try {
    await loadVersion(versionId);
  } catch (error) {
    document.querySelector("#loading-screen").textContent = error.message;
  }
});
document.querySelectorAll("[data-heatmap-campus]").forEach((button) => {
  button.addEventListener("click", () => setHeatmapCampus(button.dataset.heatmapCampus));
});
document.querySelectorAll("[data-swap-mode]").forEach((button) => {
  button.addEventListener("click", () => setHeatmapSwapMode(button.dataset.swapMode));
});
document.addEventListener("click", (event) => {
  if (!heatmapSwapSource) return;
  const heatmapEl = document.querySelector("#heatmap");
  const target = event.target instanceof Element ? event.target : null;
  const path = typeof event.composedPath === "function" ? event.composedPath() : [];
  if (heatmapEl && (path.includes(heatmapEl) || (target && heatmapEl.contains(target)))) return;
  if (Date.now() - lastHeatmapPointClickAt < 80) return;
  clearHeatmapSwapSelection();
});
document.querySelector("#annotation-buttons").addEventListener("click", (event) => {
  if (!canEdit) return;
  const button = event.target.closest("[data-annotation]");
  if (!button) return;
  const action = button.dataset.annotation;
  annotationMode = annotationMode === action ? "" : action;
  annotationStatus = "";
  heatmapSwapSource = null;
  updateAnnotationToolbar();
  renderHeatmap();
});
let heatmapResizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(heatmapResizeTimer);
  heatmapResizeTimer = setTimeout(() => {
    if (!document.querySelector("#heatmap-view").classList.contains("is-hidden")) renderHeatmap();
  }, 120);
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && currentVersion?.cloud) syncLiveCollab();
});
document.querySelector("#undo-button").addEventListener("click", undoScheduleEdit);
document.querySelector("#redo-button").addEventListener("click", redoScheduleEdit);
window.addEventListener("keydown", (event) => {
  const meta = event.metaKey || event.ctrlKey;
  const key = String(event.key || "").toLowerCase();
  const code = event.code || "";
  if (meta && !event.altKey && (key === "k" || code === "KeyK")) {
    event.preventDefault();
    const input = document.querySelector("#person-search");
    input.focus();
    input.select();
    return;
  }
  const target = event.target instanceof Element ? event.target : null;
  const typing = target?.closest("input:not([type='button']):not([type='submit']):not([type='checkbox']):not([type='radio']), textarea, [contenteditable='true']");
  if (typing) return;
  if (document.querySelector("dialog[open], .rules-overlay:not([hidden]), .schedule-auth-overlay")) return;
  if (key === "escape" && heatmapSwapSource) {
    clearHeatmapSwapSelection();
    return;
  }
  if (!meta || event.altKey) return;
  const isZ = key === "z" || code === "KeyZ";
  const isY = key === "y" || code === "KeyY";
  const undo = isZ && !event.shiftKey;
  const redo = (isZ && event.shiftKey) || (isY && !event.shiftKey);
  if (!undo && !redo) return;
  event.preventDefault();
  const button = document.querySelector(undo ? "#undo-button" : "#redo-button");
  if (button && !button.disabled) button.click();
}, true);

function initOuterScrollbars() {
  if (typeof document.createElement !== "function" || typeof window.addEventListener !== "function") return;
  const scrollContainers = document.querySelectorAll(".table-scroll, .heatmap-scroll, .weekend-stats-scroll, .room-chart-scroll, .campus-chart-scroll");
  const syncAll = [];

  const attachNativeScrollTint = (target, classTarget = target) => {
    if (!target || typeof target.addEventListener !== "function") return;
    let timer = 0;
    target.addEventListener("scroll", () => {
      classTarget.classList?.add("is-scrolling");
      clearTimeout(timer);
      timer = setTimeout(() => classTarget.classList?.remove("is-scrolling"), 700);
    }, { passive: true });
  };
  if (document.documentElement) attachNativeScrollTint(window, document.documentElement);
  document.querySelectorAll(".comment-list, .rules-content, .rules-tabs, #recycle-list").forEach((el) => attachNativeScrollTint(el));

  scrollContainers.forEach((scrollEl) => {
    const panel = scrollEl.closest?.(".panel");
    if (!panel || panel.dataset.outerScrollbarBound) return;
    panel.dataset.outerScrollbarBound = "1";

    const vTrack = document.createElement("div");
    vTrack.className = "outer-scrollbar is-vertical";
    vTrack.setAttribute("aria-hidden", "true");
    vTrack.hidden = true;
    const vThumb = document.createElement("div");
    vThumb.className = "outer-scrollbar-thumb";
    vTrack.append(vThumb);

    const hTrack = document.createElement("div");
    hTrack.className = "outer-scrollbar is-horizontal";
    hTrack.setAttribute("aria-hidden", "true");
    hTrack.hidden = true;
    const hThumb = document.createElement("div");
    hThumb.className = "outer-scrollbar-thumb";
    hTrack.append(hThumb);

    panel.append(vTrack, hTrack);

    let rafId = 0;
    let lastTop = scrollEl.scrollTop;
    let lastLeft = scrollEl.scrollLeft;
    let vScrollTimer = 0;
    let hScrollTimer = 0;

    const sync = () => {
      rafId = 0;
      const clientH = scrollEl.clientHeight;
      const scrollH = scrollEl.scrollHeight;
      const maxY = scrollH - clientH;
      if (maxY > 1 && clientH > 0) {
        vTrack.hidden = false;
        vTrack.style.top = `${scrollEl.offsetTop}px`;
        vTrack.style.height = `${clientH}px`;
        const pad = 4;
        const availH = Math.max(24, clientH - pad);
        const thumbH = Math.max(24, Math.min(availH, Math.round((clientH / scrollH) * availH)));
        const top = 2 + Math.round((scrollEl.scrollTop / maxY) * Math.max(0, availH - thumbH));
        vThumb.style.height = `${thumbH}px`;
        vThumb.style.top = `${top}px`;
      } else {
        vTrack.hidden = true;
      }

      const clientW = scrollEl.clientWidth;
      const scrollW = scrollEl.scrollWidth;
      const maxX = scrollW - clientW;
      if (maxX > 1 && clientW > 0) {
        hTrack.hidden = false;
        hTrack.style.left = `${scrollEl.offsetLeft}px`;
        hTrack.style.width = `${clientW}px`;
        const pad = 4;
        const availW = Math.max(28, clientW - pad);
        const thumbW = Math.max(28, Math.min(availW, Math.round((clientW / scrollW) * availW)));
        const left = 2 + Math.round((scrollEl.scrollLeft / maxX) * Math.max(0, availW - thumbW));
        hThumb.style.width = `${thumbW}px`;
        hThumb.style.left = `${left}px`;
      } else {
        hTrack.hidden = true;
      }
    };

    const scheduleSync = () => {
      if (rafId) return;
      rafId = typeof window.requestAnimationFrame === "function"
        ? window.requestAnimationFrame(sync)
        : setTimeout(sync, 16);
    };
    syncAll.push(scheduleSync);

    scrollEl.addEventListener("scroll", () => {
      const top = scrollEl.scrollTop;
      const left = scrollEl.scrollLeft;
      if (top !== lastTop) {
        lastTop = top;
        vTrack.classList.add("is-scrolling");
        clearTimeout(vScrollTimer);
        vScrollTimer = setTimeout(() => vTrack.classList.remove("is-scrolling"), 700);
      }
      if (left !== lastLeft) {
        lastLeft = left;
        hTrack.classList.add("is-scrolling");
        clearTimeout(hScrollTimer);
        hScrollTimer = setTimeout(() => hTrack.classList.remove("is-scrolling"), 700);
      }
      scheduleSync();
    }, { passive: true });

    const bindDrag = (track, thumb, vertical) => {
      thumb.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        thumb.setPointerCapture?.(event.pointerId);
        track.classList.add("is-dragging");
        const startCoord = vertical ? event.clientY : event.clientX;
        const startScroll = vertical ? scrollEl.scrollTop : scrollEl.scrollLeft;
        const trackLen = Math.max(1, (vertical ? track.clientHeight : track.clientWidth) - 4);
        const thumbLen = vertical ? thumb.offsetHeight : thumb.offsetWidth;
        const travel = Math.max(1, trackLen - thumbLen);
        const maxScroll = vertical
          ? Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight)
          : Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);

        const onMove = (moveEvent) => {
          const delta = (vertical ? moveEvent.clientY : moveEvent.clientX) - startCoord;
          const next = Math.max(0, Math.min(maxScroll, startScroll + (delta / travel) * maxScroll));
          if (vertical) scrollEl.scrollTop = next;
          else scrollEl.scrollLeft = next;
        };
        const onUp = (upEvent) => {
          track.classList.remove("is-dragging");
          thumb.releasePointerCapture?.(upEvent.pointerId);
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          window.removeEventListener("pointercancel", onUp);
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
      });

      track.addEventListener("pointerdown", (event) => {
        if (event.target === thumb) return;
        event.preventDefault();
        const rect = track.getBoundingClientRect();
        const thumbLen = vertical ? thumb.offsetHeight : thumb.offsetWidth;
        const trackLen = Math.max(1, (vertical ? rect.height : rect.width) - 4);
        const travel = Math.max(1, trackLen - thumbLen);
        const clickPos = (vertical ? event.clientY - rect.top : event.clientX - rect.left) - 2 - thumbLen / 2;
        const ratio = Math.max(0, Math.min(1, clickPos / travel));
        if (vertical) scrollEl.scrollTop = ratio * Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
        else scrollEl.scrollLeft = ratio * Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
      });
    };

    bindDrag(vTrack, vThumb, true);
    bindDrag(hTrack, hThumb, false);

    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(scheduleSync);
      ro.observe(scrollEl);
      if (scrollEl.firstElementChild) ro.observe(scrollEl.firstElementChild);
    }
    if (typeof MutationObserver === "function") {
      const mo = new MutationObserver(scheduleSync);
      mo.observe(scrollEl, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "hidden", "data-campus"] });
    }
    scheduleSync();
  });

  window.addEventListener("resize", () => syncAll.forEach((fn) => fn()));
}
initOuterScrollbars();
init();
