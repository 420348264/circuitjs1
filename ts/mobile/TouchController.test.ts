import { describe, it, expect } from "vitest";
import { WirePlanner, updateBoxSelection, type BoxSelectable } from "./TouchController";

const GRID = 16;

function fakeElm(x: number, y: number, w: number, h: number): BoxSelectable & { selected: boolean } {
    const e: BoxSelectable & { selected: boolean } = {
        boundingBox: { x, y, width: w, height: h },
        selected: false,
        setSelected(b: boolean) { this.selected = b; },
    };
    return e;
}

describe("updateBoxSelection", () => {
    it("selects only elements fully inside the box", () => {
        const inside = fakeElm(100, 100, 33, 65);
        const straddling = fakeElm(90, 100, 33, 65);
        const outside = fakeElm(300, 100, 33, 65);
        const n = updateBoxSelection([inside, straddling, outside], 96, 96, 200, 200);
        expect(n).toBe(1);
        expect(inside.selected).toBe(true);
        expect(straddling.selected).toBe(false);
        expect(outside.selected).toBe(false);
    });

    it("works when dragged from any corner", () => {
        const e = fakeElm(100, 100, 33, 65);
        expect(updateBoxSelection([e], 200, 200, 96, 96)).toBe(1);
        expect(e.selected).toBe(true);
    });

    it("counts a box framed exactly around an element (inclusive far edge)", () => {
        // bounding boxes are 1 unit wider than the element, so framing the
        // element exactly still contains it
        const e = fakeElm(100, 100, 33, 129);
        expect(updateBoxSelection([e], 100, 100, 132, 228)).toBe(1);
    });

    it("deselects elements that fall out of a shrinking box", () => {
        const a = fakeElm(100, 100, 33, 65);
        const b = fakeElm(200, 100, 33, 65);
        expect(updateBoxSelection([a, b], 96, 96, 300, 200)).toBe(2);
        expect(updateBoxSelection([a, b], 96, 96, 150, 200)).toBe(1);
        expect(a.selected).toBe(true);
        expect(b.selected).toBe(false);
    });

    it("selects nothing for an empty box", () => {
        const e = fakeElm(100, 100, 33, 65);
        expect(updateBoxSelection([e], 100, 100, 100, 100)).toBe(0);
        expect(e.selected).toBe(false);
    });
});

describe("WirePlanner", () => {
    // feed a list of finger positions; returns the elbows committed
    function trace(start: { x: number; y: number }, pts: { x: number; y: number }[]): { plan: WirePlanner; elbows: { x: number; y: number }[] } {
        const plan = new WirePlanner(start);
        const elbows: { x: number; y: number }[] = [];
        for (const p of pts) {
            const e = plan.move(p, GRID);
            if (e != null)
                elbows.push(e);
        }
        return { plan, elbows };
    }

    it("a near-straight line with small jitter never turns", () => {
        const pts: { x: number; y: number }[] = [];
        for (let x = 16; x <= 192; x += 16)
            pts.push({ x, y: (x / 16) % 2 === 0 ? 4 : -4 });
        const { plan, elbows } = trace({ x: 0, y: 0 }, pts);
        expect(plan.dir).toBe("h");
        expect(elbows).toEqual([]);
    });

    it("does not lock a direction before two grids", () => {
        const plan = new WirePlanner({ x: 0, y: 0 });
        expect(plan.move({ x: 16, y: 0 }, GRID)).toBe(null);
        expect(plan.dir).toBe(null);
        expect(plan.move({ x: 32, y: 0 }, GRID)).toBe(null);
        expect(plan.dir).toBe("h");
    });

    it("an L shape turns once, at the corner", () => {
        const pts = [
            { x: 16, y: 0 }, { x: 32, y: 0 }, { x: 48, y: 0 }, { x: 64, y: 0 },
            { x: 80, y: 0 }, { x: 96, y: 0 },
            { x: 96, y: 16 }, { x: 96, y: 32 },
            { x: 96, y: 48 }, { x: 96, y: 64 },
        ];
        const { plan, elbows } = trace({ x: 0, y: 0 }, pts);
        expect(elbows).toEqual([{ x: 96, y: 0 }]);
        expect(plan.dir).toBe("v");
        expect(plan.segStart).toEqual({ x: 96, y: 0 });
    });

    it("a long horizontal run can still turn", () => {
        const pts: { x: number; y: number }[] = [];
        for (let x = 16; x <= 256; x += 16)
            pts.push({ x, y: 0 });
        pts.push({ x: 256, y: 16 }, { x: 256, y: 32 }, { x: 256, y: 48 });
        const { elbows } = trace({ x: 0, y: 0 }, pts);
        expect(elbows).toEqual([{ x: 256, y: 0 }]);
    });

    it("a diagonal drift does not turn", () => {
        const pts = [
            { x: 16, y: 16 }, { x: 32, y: 32 }, { x: 48, y: 48 },
            { x: 64, y: 64 }, { x: 80, y: 80 },
        ];
        const { plan, elbows } = trace({ x: 0, y: 0 }, pts);
        expect(elbows).toEqual([]);
        expect(plan.dir).toBe("h");
    });

    it("a short run finishes straight instead of being dropped", () => {
        const plan = new WirePlanner({ x: 0, y: 0 });
        expect(plan.finish({ x: 16, y: 0 }, GRID)).toEqual({ x: 16, y: 0 });
        expect(plan.dir).toBe("h");
        const still = new WirePlanner({ x: 0, y: 0 });
        expect(still.finish({ x: 0, y: 0 }, GRID)).toBe(null);
        expect(still.dir).toBe(null);
    });

    it("runEnd stays on the locked axis", () => {
        const plan = new WirePlanner({ x: 0, y: 0 });
        plan.move({ x: 32, y: 0 }, GRID);
        expect(plan.runEnd({ x: 80, y: 24 })).toEqual({ x: 80, y: 0 });
    });
});
