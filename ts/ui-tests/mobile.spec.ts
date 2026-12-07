// UI tests of the touch UI (mobile.html), on an emulated iPhone. Touches are sent with the
// Chrome DevTools protocol (Input.dispatchTouchEvent), which gives real multi-touch.
//
// The app is reached through window.__app, which mobile-main.ts sets when the URL has ?uitest.

import { test, expect, devices, type Page, type CDPSession } from "@playwright/test";

const { defaultBrowserType: _ignored, ...iPhone } = devices["iPhone 13"];
test.use({ ...iPhone, deviceScaleFactor: 1 });

type Pt = [number, number];

class Touch {
    constructor(readonly page: Page, readonly cdp: CDPSession) {}

    static async create(page: Page): Promise<Touch> {
        return new Touch(page, await page.context().newCDPSession(page));
    }

    private send(type: "touchStart" | "touchMove" | "touchEnd", pts: Pt[]) {
        return this.cdp.send("Input.dispatchTouchEvent", {
            type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: i })),
        });
    }

    async tap(p: Pt) {
        await this.send("touchStart", [p]);
        await this.send("touchEnd", []);
    }

    async drag(a: Pt, b: Pt, steps = 10) {
        await this.send("touchStart", [a]);
        for (let i = 1; i <= steps; i++) {
            await this.send("touchMove", [[a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps]]);
            await this.page.waitForTimeout(20);
        }
        await this.send("touchEnd", []);
    }

    async longPressDrag(a: Pt, b: Pt, steps = 10) {
        await this.send("touchStart", [a]);
        // past the 500ms long-press: box selection starts, then the drag draws the box
        await this.page.waitForTimeout(650);
        for (let i = 1; i <= steps; i++) {
            await this.send("touchMove", [[a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps]]);
            await this.page.waitForTimeout(20);
        }
        await this.send("touchEnd", []);
    }

    async dragPath(pts: Pt[]) {
        await this.send("touchStart", [pts[0]]);
        for (const p of pts.slice(1)) {
            await this.send("touchMove", [p]);
            await this.page.waitForTimeout(20);
        }
        await this.send("touchEnd", []);
    }

    async pinch(c: Pt, d0: number, d1: number, steps = 10) {
        const pts = (d: number): Pt[] => [[c[0] - d / 2, c[1]], [c[0] + d / 2, c[1]]];
        await this.send("touchStart", pts(d0));
        for (let i = 1; i <= steps; i++)
            await this.send("touchMove", pts(d0 + (d1 - d0) * i / steps));
        await this.send("touchEnd", []);
    }
}

async function open(page: Page, query = "", minElms = 1): Promise<string[]> {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    await page.goto("mobile.html?uitest=1" + query);
    await page.waitForFunction(n => (window as any).__app?.mouse != null && (window as any).__app.elmList.length >= n, minElms);
    // (the circuit is loaded after the app starts)
    await expect(page.locator(".mTitle")).not.toHaveText(/^CircuitJS/);
    return errors;
}

// page coordinates of a point in the circuit
function toPage(page: Page, x: number, y: number): Promise<Pt> {
    return page.evaluate(([x, y]) => {
        const app = (window as any).__app;
        const r = app.ui.cv.getBoundingClientRect();
        const t = app.transform;
        return [r.left + x * t[0] + t[4], r.top + y * t[3] + t[5]] as [number, number];
    }, [x, y]);
}

// page coordinates of the middle of the n-th element of the given class
async function elmCenter(page: Page, cls: string, n = 0): Promise<Pt> {
    const g = await page.evaluate(([cls, n]) => {
        const e = (window as any).__app.elmList.filter((e: any) => e.constructor.name === cls)[n];
        return [(e.x + e.x2) / 2, (e.y + e.y2) / 2];
    }, [cls, n] as const);
    return toPage(page, g[0], g[1]);
}

test.skip(({ browserName }) => browserName !== "chromium", "uses the Chrome DevTools protocol for touches");

test("loads, with the canvas between the bars and no errors", async ({ page }) => {
    const errors = await open(page);
    await expect(page.locator(".mTopBar")).toBeVisible();
    await expect(page.locator(".mBottomBar").first()).toBeVisible();
    await expect(page.locator(".menuBar, .mainToolbar").first()).toBeHidden();
    const geo = await page.evaluate(() => {
        const cv = (window as any).__app.ui.cv.getBoundingClientRect();
        const top = document.querySelector(".mTopBar")!.getBoundingClientRect();
        const bottom = document.querySelector(".mBottomBar")!.getBoundingClientRect();
        return { cvTop: cv.top, cvBottom: cv.bottom, cvWidth: cv.width, top: top.bottom, bottom: bottom.top };
    });
    expect(geo.cvTop).toBeCloseTo(geo.top, 0);
    expect(geo.cvBottom).toBeCloseTo(geo.bottom, 0);
    expect(geo.cvWidth).toBe(390);
    expect(errors).toEqual([]);
});

test("the circuit list loads Voltage Divider", async ({ page }) => {
    await open(page);
    await page.locator(".mTitle").tap();
    await page.locator(".mSearch").fill("voltage divider");
    await page.locator(".mRow", { hasText: "Voltage Divider" }).first().tap();
    await expect(page.locator(".mTitle")).toContainText("Voltage Divider");
    await expect(page.locator(".mSheet")).toBeHidden();
    await expect.poll(() => page.evaluate(() =>
        (window as any).__app.elmList.filter((e: any) => e.constructor.name === "ResistorElm").length)).toBe(6);
});

test("tapping a resistor opens its sheet; the slider changes it; undo restores it", async ({ page }) => {
    await open(page, "&startCircuit=ohms.txt");
    const touch = await Touch.create(page);
    // a little off the resistor: a fingertip doesn't have to hit it exactly
    const c = await elmCenter(page, "ResistorElm");
    await touch.tap([c[0], c[1] + 10]);
    await expect(page.locator(".mSheet")).toBeVisible();
    await expect(page.locator(".mSheetTitle")).toHaveText("Resistor");
    await expect(page.locator(".mInfo")).toContainText("I =");

    const r = () => page.evaluate(() => (window as any).__app.elmList.find((e: any) => e.constructor.name === "ResistorElm").resistance);
    const before = await r();
    await page.locator(".mSlider").first().evaluate((s: HTMLInputElement) => {
        s.value = String(Number(s.value) + 200);
        s.dispatchEvent(new Event("input"));
        s.dispatchEvent(new Event("change"));
    });
    const after = await r();
    expect(after).toBeGreaterThan(before);
    await expect(page.locator(".mValue").first()).not.toHaveValue("");

    await page.locator(".mStep", { hasText: "+" }).first().tap();
    expect(await r()).toBeGreaterThan(after);

    await page.locator(".mValue").first().fill("2k2");
    await page.locator(".mValue").first().press("Enter");
    await expect.poll(r).toBe(2200);

    // undo is in the edit bar
    await page.locator(".mBarBtn", { hasText: "Edit" }).tap();
    await page.locator(".mEditBar .mBarBtn", { hasText: "Undo" }).tap();
    expect(await r()).not.toBe(2200);
});

test("tapping a switch toggles it", async ({ page }) => {
    await open(page, "&startCircuit=lrc.txt");
    const touch = await Touch.create(page);
    const pos = () => page.evaluate(() => (window as any).__app.elmList.find((e: any) => e.constructor.name === "SwitchElm").position);
    const p0 = await pos();
    await touch.tap(await elmCenter(page, "SwitchElm"));
    await expect.poll(pos).not.toBe(p0);
});

test("pinching zooms around the fingers, and dragging pans", async ({ page }) => {
    await open(page);
    const touch = await Touch.create(page);
    const t0: number[] = await page.evaluate(() => (window as any).__app.transform.slice());
    const c: Pt = [195, 300];
    await touch.pinch(c, 100, 200);
    const t1: number[] = await page.evaluate(() => (window as any).__app.transform.slice());
    expect(t1[0]).toBeCloseTo(Math.min(t0[0] * 2, 2.5), 2);
    // the circuit point under the fingers stays there
    const cvTop = await page.evaluate(() => (window as any).__app.ui.cv.getBoundingClientRect().top);
    const g0 = (c[0] - t0[4]) / t0[0], g1 = (c[0] - t1[4]) / t1[0];
    expect(g1).toBeCloseTo(g0, 1);
    expect((c[1] - cvTop - t1[5]) / t1[0]).toBeCloseTo((c[1] - cvTop - t0[5]) / t0[0], 1);

    await touch.drag([200, 300], [240, 360]);
    const t2: number[] = await page.evaluate(() => (window as any).__app.transform.slice());
    expect(t2[4] - t1[4]).toBeCloseTo(40, 0);
    expect(t2[5] - t1[5]).toBeCloseTo(60, 0);
});

test("in edit mode, a resistor can be added from the palette and wired up", async ({ page }) => {
    await open(page, "&startCircuit=blank.txt", 0);
    const touch = await Touch.create(page);
    const count = () => page.evaluate(() => (window as any).__app.elmList.length);
    await page.locator(".mBarBtn", { hasText: "Edit" }).tap();
    const n0 = await count();
    await page.locator(".mEditBar .mBarBtn", { hasText: "Add" }).tap();
    await page.locator(".mTile", { hasText: "Resistor" }).tap();
    await expect(page.locator(".mModeBar")).toBeVisible();
    await touch.tap([150, 200]);
    await expect.poll(count).toBe(n0 + 1);
    // its sheet opens, to set its value
    await expect(page.locator(".mSheetTitle")).toHaveText("Resistor");
    await page.locator(".mSheetClose").tap();

    // draw a wire from one of its ends
    await page.locator(".mEditBar .mBarBtn", { hasText: "Wire" }).tap();
    const end = await page.evaluate(() => {
        const e = (window as any).__app.elmList.at(-1);
        return [e.x2, e.y2];
    });
    const a = await toPage(page, end[0], end[1]);
    await touch.drag([a[0] + 4, a[1] + 4], [a[0] + 4, a[1] + 120]);
    await expect.poll(count).toBe(n0 + 2);
    const wire = await page.evaluate(() => {
        const e = (window as any).__app.elmList.at(-1);
        return [e.constructor.name, e.x, e.y];
    });
    // it starts exactly on the resistor's end, though the finger was a bit off
    expect(wire).toEqual(["WireElm", end[0], end[1]]);
    await page.locator(".mModeBar .mChip", { hasText: "Done" }).tap();

    // move the resistor with a finger, and undo that
    const pos = () => page.evaluate(() => {
        const e = (window as any).__app.elmList.find((e: any) => e.constructor.name === "ResistorElm");
        return [e.x, e.y];
    });
    const p0 = await pos();
    const c = await elmCenter(page, "ResistorElm");
    await touch.drag([c[0], c[1] + 5], [c[0] + 80, c[1] + 85], 12);
    await expect.poll(pos).not.toEqual(p0);
    await page.locator(".mEditBar .mBarBtn", { hasText: "Undo" }).tap();
    await expect.poll(pos).toEqual(p0);
});

// three resistors in a row; the box in the tests frames the first two
const THREE_RESISTORS =
    "$ 1 5.0E-6 10.391409633455755 50 5 50\n" +
    "r 128 128 128 192 0 100.0\n" +
    "r 256 128 256 192 0 1000.0\n" +
    "r 448 128 448 192 0 100.0\n";

const BLANK = "$ 1 5.0E-6 10 50 5.0\n";

// open() also waits for the title to change, which a ?cct= circuit never does
async function openCircuit(page: Page, cct: string, minElms: number): Promise<string[]> {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
    await page.goto("mobile.html?uitest=1&cct=" + encodeURIComponent(cct));
    await page.waitForFunction(n => (window as any).__app?.mouse != null && (window as any).__app.elmList.length >= n, minElms);
    return errors;
}

async function editMode(page: Page) {
    await page.locator(".mBarBtn", { hasText: "Edit" }).tap();
    await expect(page.locator(".mEditBar")).toBeVisible();
}

function selectedCount(page: Page): Promise<number> {
    return page.evaluate(() => (window as any).__app.elmList.filter((e: any) => e.selected).length);
}

// page points framing the first two resistors, with a margin so the press
// starts on clearly empty canvas (outside HitTest's fingertip radius).
// The circuit is centered first (mobile centering leaves only a 48-unit
// margin), so the corners are clamped into the canvas.
async function boxAroundFirstTwo(page: Page): Promise<[Pt, Pt]> {
    const corners = await page.evaluate(() => {
        const app = (window as any).__app;
        app.centerCircuit();
        app.repaint();
        const r = app.ui.cv.getBoundingClientRect();
        const t = app.transform;
        const res = app.elmList.filter((e: any) => e.constructor.name === "ResistorElm");
        const s = (gx: number, gy: number): Pt => [r.left + gx * t[0] + t[4], r.top + gy * t[3] + t[5]];
        const b0 = res[0].boundingBox, b1 = res[1].boundingBox;
        const a = s(b0.x, b0.y), b = s(b1.x + b1.width, b1.y + b1.height);
        const M = 28; // > HitTest.RADIUS (22px), small enough to stay on screen
        const clampX = (x: number) => Math.max(r.left + 2, Math.min(r.left + r.width - 2, x));
        const clampY = (y: number) => Math.max(r.top + 2, Math.min(r.top + r.height - 2, y));
        return [[clampX(a[0] - M), clampY(a[1] - M)], [clampX(b[0] + M), clampY(b[1] + M)]] as [Pt, Pt];
    });
    return corners;
}

function resistorPositions(page: Page): Promise<[number, number][]> {
    return page.evaluate(() => (window as any).__app.elmList
        .filter((e: any) => e.constructor.name === "ResistorElm")
        .map((e: any) => [e.x, e.y] as [number, number]));
}

test("long-press box-selects two resistors; Copy puts the copies beside them", async ({ page }) => {
    const errors = await openCircuit(page, THREE_RESISTORS, 3);
    const touch = await Touch.create(page);
    await editMode(page);
    const [a, b] = await boxAroundFirstTwo(page);
    await touch.longPressDrag(a, b);
    await expect(page.locator(".mSelBar")).toBeVisible();
    await expect(page.locator(".mSelBar .mModeLabel")).toContainText("2");
    await expect.poll(() => selectedCount(page)).toBe(2);

    const before = await resistorPositions(page);
    await page.locator(".mSelBar .mChip").nth(0).tap(); // Copy
    await expect(page.locator(".mSelBar")).toBeHidden();
    const after = await resistorPositions(page);
    expect(after.length).toBe(before.length + 2);
    // the copies sit to the right of the originals, not on top of them
    const orig = new Set(before.map(([x, y]) => x + "," + y));
    const copies = after.filter(([x, y]) => !orig.has(x + "," + y));
    expect(copies.length).toBe(2);
    for (const [x] of copies)
        expect(x).toBeGreaterThan(256);
    expect(errors).toEqual([]);
});

test("long-press box-selects; Delete removes them and Undo brings them back", async ({ page }) => {
    const errors = await openCircuit(page, THREE_RESISTORS, 3);
    const touch = await Touch.create(page);
    await editMode(page);
    const [a, b] = await boxAroundFirstTwo(page);
    await touch.longPressDrag(a, b);
    await expect(page.locator(".mSelBar")).toBeVisible();
    await page.locator(".mSelBar .mChip").nth(1).tap(); // Delete
    await expect(page.locator(".mSelBar")).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as any).__app.elmList.length)).toBe(1);
    await expect(page.locator(".mEditBar .mBarBtn", { hasText: "Undo" })).toBeEnabled();
    await page.locator(".mEditBar .mBarBtn", { hasText: "Undo" }).tap();
    await expect.poll(() => page.evaluate(() => (window as any).__app.elmList.length)).toBe(3);
    expect(errors).toEqual([]);
});

test("long-press on an element still opens its sheet, not box selection", async ({ page }) => {
    const errors = await openCircuit(page, THREE_RESISTORS, 3);
    const touch = await Touch.create(page);
    await editMode(page);
    const c = await elmCenter(page, "ResistorElm");
    await touch.longPressDrag(c, c); // hold, without moving
    await expect(page.locator(".mSheet")).toBeVisible();
    await expect(page.locator(".mSelBar")).toBeHidden();
    expect(errors).toEqual([]);
});

test("a near-straight wire with jitter stays one wire", async ({ page }) => {
    const errors = await openCircuit(page, BLANK, 0);
    const touch = await Touch.create(page);
    await editMode(page);
    await page.locator(".mEditBar .mBarBtn", { hasText: "Wire" }).tap();
    const count = () => page.evaluate(() => (window as any).__app.elmList.length);
    const n0 = await count();
    // a horizontal run with +/-6 grid units of vertical wobble: under the
    // 2-grid turn threshold the whole way, so no elbow
    const pts: Pt[] = [];
    for (let x = 128; x <= 288; x += 16)
        pts.push(await toPage(page, x, 128 + ((x / 16) % 2 === 0 ? 6 : -6)));
    await touch.dragPath(pts);
    await expect.poll(count).toBe(n0 + 1);
    const wire = await page.evaluate(() => {
        const e = (window as any).__app.elmList.at(-1);
        return [e.constructor.name, e.x, e.y, e.x2, e.y2];
    });
    expect(wire[0]).toBe("WireElm");
    expect(wire[2]).toBe(wire[4]); // horizontal: y === y2
    await page.locator(".mModeBar .mChip", { hasText: "Done" }).tap();
    expect(errors).toEqual([]);
});

test("an L-shaped wire still turns", async ({ page }) => {
    const errors = await openCircuit(page, BLANK, 0);
    const touch = await Touch.create(page);
    await editMode(page);
    await page.locator(".mEditBar .mBarBtn", { hasText: "Wire" }).tap();
    const count = () => page.evaluate(() => (window as any).__app.elmList.length);
    const n0 = await count();
    const pts: Pt[] = [];
    for (let x = 128; x <= 256; x += 16)
        pts.push(await toPage(page, x, 128));
    for (let y = 144; y <= 256; y += 16)
        pts.push(await toPage(page, 256, y));
    await touch.dragPath(pts);
    await expect.poll(count).toBe(n0 + 2);
    const wires = await page.evaluate(() => (window as any).__app.elmList.slice(-2)
        .map((e: any) => [e.constructor.name, e.x, e.y, e.x2, e.y2]));
    expect(wires[0][0]).toBe("WireElm");
    expect(wires[0][2]).toBe(wires[0][4]); // first leg horizontal: y === y2
    expect(wires[1][0]).toBe("WireElm");
    expect(wires[1][1]).toBe(wires[1][3]); // second leg vertical: x === x2
    await page.locator(".mModeBar .mChip", { hasText: "Done" }).tap();
    expect(errors).toEqual([]);
});

test.describe("box selection labels in Chinese", () => {
    test.use({ locale: "zh-CN" });

    test("the action bar reads 复制 / 删除 / 取消", async ({ page }) => {
        const errors = await openCircuit(page, THREE_RESISTORS, 3);
        const touch = await Touch.create(page);
        await page.locator(".mBarBtn", { hasText: "编辑" }).tap();
        await expect(page.locator(".mEditBar")).toBeVisible();
        const [a, b] = await boxAroundFirstTwo(page);
        await touch.longPressDrag(a, b);
        await expect(page.locator(".mSelBar")).toBeVisible();
        await expect(page.locator(".mSelBar .mModeLabel")).toHaveText("已选 2");
        await expect(page.locator(".mSelBar .mChip").nth(0)).toHaveText("复制");
        await expect(page.locator(".mSelBar .mChip").nth(1)).toHaveText("删除");
        await expect(page.locator(".mSelBar .mChip").nth(2)).toHaveText("取消");
        expect(errors).toEqual([]);
    });
});
