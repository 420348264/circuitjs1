/*
    Copyright (C) Paul Falstad and Iain Sharp

    This file is part of CircuitJS1.

    CircuitJS1 is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 2 of the License, or
    (at your option) any later version.

    CircuitJS1 is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with CircuitJS1.  If not, see <http://www.gnu.org/licenses/>.
*/

// Strings of the mobile shell (mobile.html) only. Everything that comes from the
// simulator itself (element names, circuit titles, dialogs) goes through Locale.LS()
// like on the desktop page. English is the source language; Polish is the only
// translation so far. Add a language by adding a table below.

const pl: Record<string, string> = {
    "Circuits": "Układy",
    "Center": "Wyśrodkuj",
    "Scopes": "Oscyloskopy",
    "Edit": "Edytuj",
    "Done": "Gotowe",
    "+ Element": "+ Element",
    "Add": "Dodaj",
    "Wire": "Przewód",
    "Undo": "Cofnij",
    "Redo": "Ponów",
    "Cancel": "Anuluj",
    "Vertical": "Pionowo",
    "Run": "Start",
    "Pause": "Pauza",
    "Reset": "Reset",
    "Menu": "Menu",
    "Close": "Zamknij",
    "Search circuits…": "Szukaj układów…",
    "Search components…": "Szukaj elementów…",
    "Recently opened": "Ostatnio otwierane",
    "My circuit (last edited)": "Mój układ (ostatnio edytowany)",
    "Blank circuit": "Pusty układ",
    "No matches": "Brak wyników",
    "Loading…": "Wczytywanie…",
    "Can't load the circuit list": "Nie udało się wczytać listy układów",
    "Show in scope": "Pokaż na oscyloskopie",
    "All properties": "Wszystkie właściwości",
    "Rotate": "Obróć",
    "Swap terminals": "Zamień końcówki",
    "Duplicate": "Duplikuj",
    "Copy": "Kopiuj",
    "Delete": "Usuń",
    "Selected": "Zaznaczono",
    "Scope": "Oscyloskop",
    "Settings": "Ustawienia",
    "Clear": "Wyczyść",
    "Remove": "Usuń",
    "Slower": "Wolniej",
    "Faster": "Szybciej",
    "Scope height": "Wysokość oscyloskopów",
    "No scopes. Tap an element and choose “Show in scope”.":
        "Brak oscyloskopów. Dotknij elementu i wybierz „Pokaż na oscyloskopie”.",
    "Simulation speed": "Prędkość symulacji",
    "Current speed": "Prędkość prądu",
    "Show current": "Pokazuj prąd",
    "Show voltage colors": "Kolory napięć",
    "Show values": "Pokazuj wartości",
    "Show operating region": "Pokazuj region pracy",
    "European resistors": "Europejskie symbole",
    "White background": "Białe tło",
    "Share link": "Udostępnij link",
    "Save circuit to phone": "Zapisz układ w telefonie",
    "Circuit saved": "Zapisano układ",
    "Couldn't save circuit": "Nie udało się zapisać układu",
    "Import from text": "Importuj z tekstu",
    "Import circuit from file": "Importuj układ z pliku",
    "Circuit imported": "Zaimportowano układ",
    "Couldn't import circuit": "Nie udało się zaimportować układu",
    "Not a circuit file": "To nie jest plik układu",
    "Open full version": "Otwórz pełną wersję",
    "About / license": "O programie / licencja",
    "Link copied": "Skopiowano link",
    "Common": "Najczęstsze",
    "All components": "Wszystkie elementy",
    "Tap the circuit to place: ": "Dotknij układu, aby wstawić: ",
    "Draw wires with your finger": "Rysuj przewody palcem",
    "Resistor": "Rezystor",
    "Capacitor": "Kondensator",
    "Inductor": "Cewka",
    "DC source": "Źródło DC",
    "AC source": "Źródło AC",
    "Ground": "Masa",
    "Diode": "Dioda",
    "LED": "LED",
    "NPN": "NPN",
    "PNP": "PNP",
    "N-MOSFET": "N-MOSFET",
    "Op amp": "Wzm. operacyjny",
    "Switch": "Przełącznik",
    "Potentiometer": "Potencjometr",
    "Lamp": "Żarówka",
    "Voltmeter": "Woltomierz",
    "Label": "Etykieta",
    "Rail (+V)": "Szyna (+V)",
    "Push switch": "Przycisk",
    "Ammeter": "Amperomierz",
    "Value": "Wartość",
    "Invalid value": "Niepoprawna wartość",
    "Mobile UI for CircuitJS1": "Mobilny interfejs CircuitJS1",
    "Source code": "Kod źródłowy",
    "Desktop version": "Wersja desktopowa",
    "Edit mode": "Tryb edycji",
};

const zh: Record<string, string> = {
    "Circuits": "电路",
    "Center": "居中",
    "Scopes": "示波器",
    "Edit": "编辑",
    "Done": "完成",
    "+ Element": "+ 元件",
    "Add": "添加",
    "Wire": "导线",
    "Undo": "撤销",
    "Redo": "重做",
    "Cancel": "取消",
    "Vertical": "垂直",
    "Run": "运行",
    "Pause": "暂停",
    "Reset": "复位",
    "Menu": "菜单",
    "Close": "关闭",
    "Search circuits…": "搜索电路…",
    "Search components…": "搜索元件…",
    "Recently opened": "最近打开",
    "My circuit (last edited)": "我的电路（上次编辑）",
    "Blank circuit": "空白电路",
    "No matches": "无匹配结果",
    "Loading…": "加载中…",
    "Can't load the circuit list": "无法加载电路列表",
    "Show in scope": "在示波器中显示",
    "All properties": "全部属性",
    "Rotate": "旋转",
    "Swap terminals": "交换端子",
    "Duplicate": "复制",
    "Copy": "复制",
    "Delete": "删除",
    "Selected": "已选",
    "Scope": "示波器",
    "Settings": "设置",
    "Clear": "清除",
    "Remove": "移除",
    "Slower": "慢一点",
    "Faster": "快一点",
    "Scope height": "示波器高度",
    "No scopes. Tap an element and choose “Show in scope”.":
        "暂无示波器。点一个元件，选“在示波器中显示”。",
    "Simulation speed": "仿真速度",
    "Current speed": "电流速度",
    "Show current": "显示电流",
    "Show voltage colors": "显示电压颜色",
    "Show values": "显示数值",
    "Show operating region": "显示工作区",
    "European resistors": "欧式电阻符号",
    "White background": "白色背景",
    "Share link": "分享链接",
    "Save circuit to phone": "保存电路到手机",
    "Circuit saved": "电路已保存",
    "Couldn't save circuit": "保存失败",
    "Import from text": "从文本导入",
    "Import circuit from file": "从本机文件导入",
    "Circuit imported": "电路已导入",
    "Couldn't import circuit": "导入失败",
    "Not a circuit file": "这不是电路文件",
    "Open full version": "打开完整版",
    "About / license": "关于 / 许可证",
    "Link copied": "链接已复制",
    "Common": "常用",
    "All components": "全部元件",
    "Tap the circuit to place: ": "点电路图放置：",
    "Draw wires with your finger": "用手指画导线",
    "Resistor": "电阻",
    "Capacitor": "电容",
    "Inductor": "电感",
    "DC source": "直流源",
    "AC source": "交流源",
    "Ground": "接地",
    "Diode": "二极管",
    "LED": "LED",
    "NPN": "NPN",
    "PNP": "PNP",
    "N-MOSFET": "N-MOSFET",
    "Op amp": "运算放大器",
    "Switch": "开关",
    "Potentiometer": "电位器",
    "Lamp": "灯泡",
    "Voltmeter": "电压表",
    "Label": "标签",
    "Rail (+V)": "电源轨 (+V)",
    "Push switch": "按钮开关",
    "Ammeter": "电流表",
    "Value": "数值",
    "Invalid value": "数值无效",
    "Mobile UI for CircuitJS1": "CircuitJS1 手机版界面",
    "Source code": "源代码",
    "Desktop version": "桌面版",
    "Edit mode": "编辑模式",
};

const tables: Record<string, Record<string, string>> = { pl, zh };

function detectLanguage(): string {
    try {
        const qp = new URLSearchParams(window.location.search).get("lang");
        if (qp)
            return qp.toLowerCase();
    } catch (e) { /* ignore */ }
    const l = (navigator.languages && navigator.languages.length > 0 ? navigator.languages[0] : navigator.language) || "en";
    return l.toLowerCase();
}

export const mobileLang: string = detectLanguage();
const table: Record<string, string> | null = tables[mobileLang.split("-")[0]] ?? null;

// translate a mobile shell string
export function t(s: string): string {
    if (table == null)
        return s;
    return table[s] ?? s;
}
