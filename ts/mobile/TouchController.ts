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

import { CirSim } from "../CirSim";
import type { CircuitElm } from "../CircuitElm";
import { HitTest, type HitResult, type GridPoint } from "./HitTest";

export type TouchMode = "view" | "edit" | "place" | "wire";

// what TouchController needs from MobileShell
export interface TouchHost {
    mode: TouchMode;
    placeClass: string | null;
    placeVertical: boolean;
    openElement(elm: CircuitElm): void;
    openScope(index: number): void;
    closeSheet(): void;
    showSelectionBar(count: number): void;
    hideSelectionBar(): void;
    onPlaced(elm: CircuitElm | null): void;
    onElementMoved(elm: CircuitElm): void;
}

// Pure orthogonal-wire planner: given the finger's snapped grid positions it
// decides the run direction and where elbows go. Kept free of the DOM and the
// simulator so it can be unit-tested; TouchController feeds it finger positions
// and commits the segments it reports.
export class WirePlanner {
    // a run turns only after the finger is this many grids off its axis
    static readonly ELBOW_GRIDS = 2;
    readonly start: GridPoint;
    segStart: GridPoint;
    dir: "h" | "v" | null = null;
    // where the run last was (nearly) straight: a turn is measured from here,
    // not from the run's start, so a long run can still turn
    turnRef: GridPoint;
    elbows: GridPoint[] = [];

    constructor(start: GridPoint) {
        this.start = { ...start };
        this.segStart = { ...start };
        this.turnRef = { ...start };
    }

    // Feed the finger's snapped grid position. Returns the elbow this move
    // commits, or null.
    move(f: GridPoint, grid: number): GridPoint | null {
        if (this.dir == null) {
            const dx = f.x - this.segStart.x, dy = f.y - this.segStart.y;
            // no direction until the finger has moved two full grids: short
            // wobbles near the start never lock a direction
            if (Math.max(Math.abs(dx), Math.abs(dy)) < WirePlanner.ELBOW_GRIDS * grid)
                return null;
            this.dir = Math.abs(dx) >= Math.abs(dy) ? "h" : "v";
        }
        const off = this.dir === "h" ? f.y - this.segStart.y : f.x - this.segStart.x;
        // while the finger is still (nearly) on the run's axis, remember where
        // the run last was straight
        if (Math.abs(off) < grid)
            this.turnRef = { ...f };
        // switch direction only once the finger has moved clearly off axis:
        // at least two grids, and about twice as far off axis as it has moved
        // along the axis since the run last was straight
        const offSince = this.dir === "h" ? f.y - this.turnRef.y : f.x - this.turnRef.x;
        const alongSince = this.dir === "h" ? f.x - this.turnRef.x : f.y - this.turnRef.y;
        if (Math.abs(off) >= WirePlanner.ELBOW_GRIDS * grid &&
            Math.abs(offSince) > 2 * Math.abs(alongSince)) {
            const elbow: GridPoint = this.dir === "h"
                ? { x: this.turnRef.x, y: this.segStart.y }
                : { x: this.segStart.x, y: this.turnRef.y };
            this.elbows.push(elbow);
            this.segStart = elbow;
            this.dir = this.dir === "h" ? "v" : "h";
            this.turnRef = { ...elbow };
            return elbow;
        }
        return null;
    }

    // end of the current run for a finger at f, locked to the run's axis
    // (the start point while no direction is locked yet)
    runEnd(f: GridPoint): GridPoint {
        if (this.dir == null)
            return { ...this.segStart };
        return this.dir === "h"
            ? { x: f.x, y: this.segStart.y }
            : { x: this.segStart.x, y: f.y };
    }

    // A run that never reached the lock distance: lock its direction from the
    // finger and return its axis-locked end, or null if it never moved a grid.
    finish(f: GridPoint, grid: number): GridPoint | null {
        if (this.dir != null)
            return this.runEnd(f);
        const dx = f.x - this.segStart.x, dy = f.y - this.segStart.y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < grid)
            return null;
        this.dir = Math.abs(dx) >= Math.abs(dy) ? "h" : "v";
        return this.runEnd(f);
    }
}

// What a box selection can see of an element: its bounding box and its
// selected flag. (CircuitElm satisfies this structurally.)
export interface BoxSelectable {
    boundingBox: { x: number; y: number; width: number; height: number } | null;
    setSelected(b: boolean): void;
}

// Select exactly the elements whose bounding box lies fully inside the
// rectangle (either corner may be the anchor). A bounding box is one unit
// wider than the element it bounds, so its far edge is compared inclusively.
// Returns how many elements were selected.
export function updateBoxSelection(elms: BoxSelectable[], x1: number, y1: number, x2: number, y2: number): number {
    const rx1 = Math.min(x1, x2), ry1 = Math.min(y1, y2);
    const rx2 = Math.max(x1, x2), ry2 = Math.max(y1, y2);
    let n = 0;
    for (const ce of elms) {
        const bb = ce.boundingBox;
        const inside = bb != null && bb.x >= rx1 && bb.y >= ry1 &&
            bb.x + bb.width - 1 <= rx2 && bb.y + bb.height - 1 <= ry2;
        ce.setSelected(inside);
        if (inside)
            n++;
    }
    return n;
}

type Gesture = "none" | "pending" | "pan" | "pinch" | "elmDrag" | "wire" | "place" | "splitter" | "momentary" | "selectBox";

// Touch gestures on the canvas. Listens on the canvas wrapper in the capture phase and
// stops the events there, so MouseManager's own touch handlers (on the canvas) never
// see them. Editing is done by sending MouseManager synthetic mouse events, so it does
// the actual work (snapping, splitting wires, undo) exactly as with a mouse.
export class TouchController {
    static readonly DEAD_ZONE = 9;
    static readonly LONG_PRESS_MS = 500;

    private app: CirSim;
    private host: TouchHost;
    private cv: HTMLCanvasElement;
    readonly hit: HitTest;

    private gesture: Gesture = "none";
    private primaryId = -1;
    private startX = 0;          // client coordinates of the first finger at touchstart
    private startY = 0;
    private lastX = 0;           // client coordinates of the first finger, last seen
    private lastY = 0;
    private startHit: HitResult = { elm: null, scope: -1 };
    // offset from the finger to the point the synthetic mouse is at (client px)
    private offX = 0;
    private offY = 0;
    private longPressTimer: ReturnType<typeof setTimeout> | null = null;
    private dragElm: CircuitElm | null = null;
    private placeCount = 0;
    private wrapper: HTMLElement;

    // orthogonal wire drawing (wire mode): the polyline is planned in grid
    // coordinates by WirePlanner and previewed dashed on an overlay canvas;
    // real WireElms are only created (one per straight run) when a segment is
    // committed — at an elbow, or when the finger lifts. Nothing is drawn by
    // the simulator while the finger is still down.
    private wirePlan: WirePlanner | null = null;
    private wireEnd: GridPoint = { x: 0, y: 0 };
    private wireOverlay: HTMLCanvasElement | null = null;
    private wireOverlayCtx: CanvasRenderingContext2D | null = null;

    // box selection (edit mode): long-press on empty canvas, then drag
    private selAnchor: GridPoint = { x: 0, y: 0 };
    private selCurrent: GridPoint = { x: 0, y: 0 };
    private selCount = 0;
    private selOverlay: HTMLCanvasElement | null = null;
    private selOverlayCtx: CanvasRenderingContext2D | null = null;

    // pinch state
    private pinchS0 = 1;
    private pinchTx0 = 0;
    private pinchTy0 = 0;
    private pinchD0 = 1;
    private pinchMx0 = 0;
    private pinchMy0 = 0;

    constructor(app: CirSim, host: TouchHost, wrapper: HTMLElement) {
        this.app = app;
        this.host = host;
        this.wrapper = wrapper;
        this.cv = app.ui.cv;
        this.hit = new HitTest(app);
        const opts = { capture: true, passive: false };
        wrapper.addEventListener("touchstart", e => this.onTouchStart(e), opts);
        wrapper.addEventListener("touchmove", e => this.onTouchMove(e), opts);
        wrapper.addEventListener("touchend", e => this.onTouchEnd(e, false), opts);
        wrapper.addEventListener("touchcancel", e => this.onTouchEnd(e, true), opts);
        // no long-press callout or context menu on the canvas
        wrapper.addEventListener("contextmenu", e => { e.preventDefault(); e.stopPropagation(); }, true);
    }

    // ---- coordinates ----

    private canvasX(clientX: number): number { return clientX - this.cv.getBoundingClientRect().left; }
    private canvasY(clientY: number): number { return clientY - this.cv.getBoundingClientRect().top; }
    // client coordinates of a grid point, nudged inwards so MouseManager's floor() lands on it
    private gridToClientX(gx: number): number { return this.cv.getBoundingClientRect().left + this.hit.toScreenX(gx + 0.3); }
    private gridToClientY(gy: number): number { return this.cv.getBoundingClientRect().top + this.hit.toScreenY(gy + 0.3); }

    private sendMouse(type: string, clientX: number, clientY: number): void {
        const ev = new MouseEvent(type, {
            clientX, clientY, button: 0, buttons: type === "mouseup" ? 0 : 1,
            bubbles: false, cancelable: true, view: window,
        });
        this.cv.dispatchEvent(ev);
    }

    private findTouch(list: TouchList, id: number): Touch | null {
        for (let i = 0; i < list.length; i++)
            if (list[i].identifier === id)
                return list[i];
        return null;
    }

    private clearLongPress(): void {
        if (this.longPressTimer != null) {
            clearTimeout(this.longPressTimer);
            this.longPressTimer = null;
        }
    }

    private isReadOnly(): boolean {
        return this.app.ui.isReadOnly();
    }

    // ---- touch events ----

    private onTouchStart(e: TouchEvent): void {
        e.preventDefault();
        e.stopPropagation();
        if (e.touches.length >= 2) {
            this.clearLongPress();
            this.abortGesture();
            this.startPinch(e.touches[0], e.touches[1]);
            return;
        }
        const tch = e.changedTouches[0];
        this.primaryId = tch.identifier;
        this.startX = this.lastX = tch.clientX;
        this.startY = this.lastY = tch.clientY;
        const sx = this.canvasX(tch.clientX), sy = this.canvasY(tch.clientY);
        const mode = this.host.mode;

        if (mode === "place") {
            this.beginPlace(tch.clientX, tch.clientY);
            return;
        }
        if (mode === "wire") {
            this.beginWire(sx, sy);
            return;
        }

        // the divider between the circuit and the scopes
        const sm = this.app.scopeManager;
        if (sm.scopeCount > 0 && Math.abs(sy - this.app.circuitArea.height) < 14) {
            this.gesture = "splitter";
            const y = this.app.circuitArea.height - 2;
            this.offX = 0;
            this.offY = (this.cv.getBoundingClientRect().top + y) - tch.clientY;
            this.sendMouse("mousedown", tch.clientX, tch.clientY + this.offY);
            return;
        }

        this.startHit = this.hit.find(sx, sy);
        const elm = this.startHit.elm;
        if (elm != null && elm.isSwitchElm() && (elm as any).momentary && mode === "view") {
            // push buttons are held down while the finger stays on them
            this.app.mouse.setMouseElm(elm);
            this.toggleSwitch(elm);
            this.app.mouse.heldSwitchElm = elm;
            this.gesture = "momentary";
            return;
        }
        this.gesture = "pending";
        if (elm != null || this.startHit.scope >= 0) {
            this.longPressTimer = setTimeout(() => {
                this.longPressTimer = null;
                if (this.gesture !== "pending")
                    return;
                this.gesture = "none";
                this.host.hideSelectionBar();
                if (this.startHit.elm != null)
                    this.host.openElement(this.startHit.elm);
                else if (this.startHit.scope >= 0)
                    this.host.openScope(this.startHit.scope);
                navigator.vibrate?.(10);
            }, TouchController.LONG_PRESS_MS);
        } else if (mode === "edit" && !this.isReadOnly() && this.app.circuitArea.contains(sx, sy)) {
            // long-press on empty canvas: box-select, then drag. (The press
            // has to be truly empty — HitTest.find() already returns the
            // nearest element within a fingertip's radius — so a long-press on
            // or near an element keeps its old behavior above.)
            this.longPressTimer = setTimeout(() => {
                this.longPressTimer = null;
                if (this.gesture !== "pending")
                    return;
                this.beginBoxSelect();
            }, TouchController.LONG_PRESS_MS);
        }
    }

    private onTouchMove(e: TouchEvent): void {
        e.preventDefault();
        e.stopPropagation();
        if (this.gesture === "pinch") {
            if (e.touches.length >= 2)
                this.movePinch(e.touches[0], e.touches[1]);
            return;
        }
        const tch = this.findTouch(e.touches, this.primaryId);
        if (tch == null)
            return;
        const x = tch.clientX, y = tch.clientY;
        const px = this.lastX, py = this.lastY;
        this.lastX = x;
        this.lastY = y;

        switch (this.gesture) {
        case "pending": {
            if (Math.hypot(x - this.startX, y - this.startY) <= TouchController.DEAD_ZONE)
                return;
            this.clearLongPress();
            const elm = this.startHit.elm;
            if (this.host.mode === "edit" && elm != null && !this.isReadOnly())
                this.beginElmDrag(elm, x, y);
            else {
                this.gesture = "pan";
                this.pan(x - this.startX, y - this.startY);
            }
            break;
        }
        case "pan":
            this.pan(x - px, y - py);
            break;
        case "elmDrag":
        case "splitter":
            this.sendMouse("mousemove", x + this.offX, y + this.offY);
            break;
        case "wire": {
            this.wireMove(this.canvasX(x), this.canvasY(y));
            break;
        }
        case "selectBox": {
            const gx = this.hit.toGridX(this.canvasX(x)), gy = this.hit.toGridY(this.canvasY(y));
            this.selCurrent = { x: gx, y: gy };
            this.selCount = updateBoxSelection(this.app.ui.elmList,
                this.selAnchor.x, this.selAnchor.y, gx, gy);
            this.drawSelRect();
            this.app.repaint();
            break;
        }
        case "place":
            this.app.mouse.toolbarDragMove(x, y, this.host.placeVertical);
            break;
        }
    }

    private onTouchEnd(e: TouchEvent, cancelled: boolean): void {
        e.preventDefault();
        e.stopPropagation();
        this.clearLongPress();
        if (this.gesture === "pinch") {
            if (e.touches.length === 1) {
                // keep panning with the finger that's left
                const tch = e.touches[0];
                this.primaryId = tch.identifier;
                this.lastX = tch.clientX;
                this.lastY = tch.clientY;
                this.gesture = "pan";
            } else if (e.touches.length === 0)
                this.gesture = "none";
            else
                this.startPinch(e.touches[0], e.touches[1]);
            return;
        }
        if (this.findTouch(e.changedTouches, this.primaryId) == null)
            return;
        const x = this.lastX, y = this.lastY;
        const g = this.gesture;
        this.gesture = "none";
        switch (g) {
        case "pending":
            if (!cancelled)
                this.tap(this.startHit);
            break;
        case "elmDrag":
            this.sendMouse("mouseup", x + this.offX, y + this.offY);
            if (this.dragElm != null) {
                this.app.mouse.clearSelection();
                this.app.mouse.setMouseElm(this.dragElm);
                this.host.onElementMoved(this.dragElm);
            }
            this.dragElm = null;
            break;
        case "splitter":
            this.sendMouse("mouseup", x + this.offX, y + this.offY);
            break;
        case "wire":
            if (!cancelled) {
                // finish the run at the finger's current spot, then create
                // the last segment; the preview never becomes a wire on its own
                this.wireMove(this.canvasX(x), this.canvasY(y));
                const plan = this.wirePlan;
                if (plan != null && plan.dir == null) {
                    // a short run never reached the 2-grid lock: commit it
                    // straight instead of dropping it
                    const f = this.wireFingerGrid(this.canvasX(x), this.canvasY(y));
                    if (plan.finish(f, TouchController.GRID) != null)
                        this.wireEnd = this.wireConstrainedEnd(this.canvasX(x), this.canvasY(y));
                }
                if (plan != null)
                    this.commitWireSegment(plan.segStart, this.wireEnd);
            }
            this.hideWireOverlay();
            this.wirePlan = null;
            this.app.mouse.setMouseElm(null);
            break;
        case "selectBox": {
            this.hideSelOverlay();
            if (!cancelled && this.selCount > 0)
                this.host.showSelectionBar(this.selCount);
            else
                this.app.mouse.clearSelection();
            this.app.repaint();
            break;
        }
        case "place":
            if (cancelled)
                this.app.mouse.cancelToolbarDrag();
            else
                this.endPlace(x, y);
            break;
        case "momentary":
            this.releaseHeldSwitch();
            break;
        }
        this.app.repaint();
    }

    // a second finger came down: stop what the first one was doing
    private abortGesture(): void {
        switch (this.gesture) {
        case "elmDrag":
        case "splitter":
            this.sendMouse("mouseup", this.lastX + this.offX, this.lastY + this.offY);
            this.dragElm = null;
            break;
        case "wire":
            // the run in progress is only a dashed preview: nothing to undo
            this.hideWireOverlay();
            this.wirePlan = null;
            break;
        case "selectBox":
            this.hideSelOverlay();
            this.app.mouse.clearSelection();
            break;
        case "place":
            this.app.mouse.cancelToolbarDrag();
            break;
        case "momentary":
            this.releaseHeldSwitch();
            break;
        }
        this.gesture = "none";
    }

    // ---- view: pan, pinch, tap ----

    private pan(dx: number, dy: number): void {
        this.app.transform[4] += dx;
        this.app.transform[5] += dy;
        this.app.repaint();
    }

    private startPinch(a: Touch, b: Touch): void {
        this.gesture = "pinch";
        const tr = this.app.transform;
        this.pinchS0 = tr[0];
        this.pinchTx0 = tr[4];
        this.pinchTy0 = tr[5];
        this.pinchD0 = Math.max(Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), 1);
        this.pinchMx0 = this.canvasX((a.clientX + b.clientX) / 2);
        this.pinchMy0 = this.canvasY((a.clientY + b.clientY) / 2);
    }

    private movePinch(a: Touch, b: Touch): void {
        const d = Math.max(Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), 1);
        const mx = this.canvasX((a.clientX + b.clientX) / 2);
        const my = this.canvasY((a.clientY + b.clientY) / 2);
        const s = Math.max(0.2, Math.min(2.5, this.pinchS0 * d / this.pinchD0));
        // keep the grid point that was under the fingers' midpoint under it
        const gx = (this.pinchMx0 - this.pinchTx0) / this.pinchS0;
        const gy = (this.pinchMy0 - this.pinchTy0) / this.pinchS0;
        const tr = this.app.transform;
        tr[0] = tr[3] = s;
        tr[4] = mx - gx * s;
        tr[5] = my - gy * s;
        this.app.repaint();
    }

    private tap(hit: HitResult): void {
        if (hit.scope >= 0) {
            this.host.openScope(hit.scope);
            return;
        }
        const elm = hit.elm;
        if (elm == null) {
            this.app.mouse.clearSelection();
            this.app.mouse.setMouseElm(null);
            this.host.closeSheet();
            this.host.hideSelectionBar();
            // the (non-modal) property editor closes too, like a click on empty space
            CirSim.editDialog?.closeDialog();
            this.app.repaint();
            return;
        }
        if (this.host.mode === "view" && elm.isSwitchElm()) {
            this.app.mouse.setMouseElm(elm);
            this.toggleSwitch(elm);
            if ((elm as any).momentary)
                this.releaseSwitch(elm);
            return;
        }
        // a tap on an element replaces a box selection, if one is showing
        this.app.mouse.clearSelection();
        this.host.hideSelectionBar();
        this.host.openElement(elm);
    }

    // the same as MouseManager.doSwitch(), without needing the press to land in the
    // switch's (small) switch rectangle
    private toggleSwitch(elm: CircuitElm): void {
        const se = elm as any;
        se.toggle();
        if (!elm.isLogicInputElm())
            this.app.needAnalyze();
        else
            this.app.repaint();
        this.app.jsInterface?.callSwitchHook(se);
    }

    private releaseSwitch(elm: CircuitElm): void {
        const se = elm as any;
        se.mouseUp();
        this.app.jsInterface?.callSwitchHook(se);
        this.app.needAnalyze();
    }

    private releaseHeldSwitch(): void {
        const held = this.app.mouse.heldSwitchElm;
        this.app.mouse.heldSwitchElm = null;
        if (held != null)
            this.releaseSwitch(held);
    }

    // ---- edit: moving elements ----

    private beginElmDrag(elm: CircuitElm, x: number, y: number): void {
        const mouse = this.app.mouse;
        mouse.clearSelection();
        const ssx = this.canvasX(this.startX), ssy = this.canvasY(this.startY);
        // a wire grabbed near one of its ends is stretched; anything else is moved
        let grab: GridPoint;
        const handle = elm.isWireElm() ? this.hit.handleNear(elm, ssx, ssy, 16) : -1;
        if (handle >= 0) {
            const p = elm.getPost(handle);
            grab = { x: p.x, y: p.y };
        } else
            grab = this.hit.grabPoint(elm, this.hit.toGridX(ssx), this.hit.toGridY(ssy));
        const gcx = handle >= 0 ? this.cv.getBoundingClientRect().left + this.hit.toScreenX(grab.x)
                                : this.gridToClientX(grab.x);
        const gcy = handle >= 0 ? this.cv.getBoundingClientRect().top + this.hit.toScreenY(grab.y)
                                : this.gridToClientY(grab.y);
        this.offX = gcx - this.startX;
        this.offY = gcy - this.startY;
        // MouseManager.mouseSelect() keeps the current mouse element if the press is on
        // one of its handles, so this makes it stretch this wire and not another one
        // sharing the same post
        mouse.setMouseElm(elm);
        this.dragElm = elm;
        this.gesture = "elmDrag";
        this.sendMouse("mousedown", this.startX + this.offX, this.startY + this.offY);
        this.sendMouse("mousemove", x + this.offX, y + this.offY);
    }

    // ---- wire mode: orthogonal runs, committed per segment ----

    static readonly GRID = 16;

    private snapGrid(v: number): number {
        return Math.round(v / TouchController.GRID) * TouchController.GRID;
    }

    // finger position in grid coordinates, snapped to the grid
    private wireFingerGrid(sx: number, sy: number): GridPoint {
        return { x: this.snapGrid(this.hit.toGridX(sx)), y: this.snapGrid(this.hit.toGridY(sy)) };
    }

    // the end of the current segment for a finger at (sx, sy) in canvas px:
    // locked to the segment's axis, snapping to a post on the same axis
    // when there is one close by (a post off the axis would break the run)
    private wireConstrainedEnd(sx: number, sy: number): GridPoint {
        const plan = this.wirePlan;
        if (plan == null)
            return this.wireFingerGrid(sx, sy);
        const f = this.wireFingerGrid(sx, sy);
        const end = plan.runEnd(f);
        if (plan.dir == null)
            return end;
        const post = this.hit.nearestPost(this.hit.toScreenX(end.x), this.hit.toScreenY(end.y));
        if (post != null && ((plan.dir === "h" && post.y === end.y) ||
                             (plan.dir === "v" && post.x === end.x)))
            return post;
        return end;
    }

    // one synthetic press-drag-release: MouseManager creates a WireElm,
    // snaps it to the grid and commits it (with undo + recovery write)
    private commitWireSegment(from: GridPoint, to: GridPoint): void {
        if (from.x === to.x && from.y === to.y)
            return;
        this.sendMouse("mousedown", this.gridToClientX(from.x), this.gridToClientY(from.y));
        this.sendMouse("mousemove", this.gridToClientX(to.x), this.gridToClientY(to.y));
        this.sendMouse("mouseup", this.gridToClientX(to.x), this.gridToClientY(to.y));
    }

    private beginWire(sx: number, sy: number): void {
        if (this.isReadOnly())
            return;
        this.gesture = "wire";
        // start at the nearest post, else the finger, snapped to the grid
        const post = this.hit.nearestPost(sx, sy);
        const start: GridPoint = post ?? this.wireFingerGrid(sx, sy);
        this.wirePlan = new WirePlanner(start);
        this.wireEnd = start;
        this.setupWireOverlay();
        this.drawWirePreview();
    }

    // Track the finger. The planner locks the run to horizontal/vertical and
    // reports an elbow when the finger turns clearly off the locked axis; the
    // run so far is then committed and a new one starts at the elbow.
    private wireMove(sx: number, sy: number): void {
        const plan = this.wirePlan;
        if (plan == null)
            return;
        const f = this.wireFingerGrid(sx, sy);
        const prevSeg = plan.segStart;
        const elbow = plan.move(f, TouchController.GRID);
        if (elbow != null)
            this.commitWireSegment(prevSeg, elbow);
        this.wireEnd = plan.dir == null ? plan.segStart : this.wireConstrainedEnd(sx, sy);
        this.drawWirePreview();
    }

    // ---- dashed preview overlays ----

    // an overlay canvas exactly over the circuit canvas, for dashed previews
    private makeOverlay(existing: HTMLCanvasElement | null): [HTMLCanvasElement, CanvasRenderingContext2D | null] {
        let c = existing;
        if (c == null) {
            c = document.createElement("canvas");
            c.style.cssText = "position:absolute;pointer-events:none;z-index:5;";
            this.wrapper.appendChild(c);
        }
        // sit exactly over the circuit canvas, so canvas pixels line up
        c.style.left = this.cv.offsetLeft + "px";
        c.style.top = this.cv.offsetTop + "px";
        c.style.width = this.cv.clientWidth + "px";
        c.style.height = this.cv.clientHeight + "px";
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        c.width = Math.max(1, Math.round(this.cv.clientWidth * dpr));
        c.height = Math.max(1, Math.round(this.cv.clientHeight * dpr));
        c.style.display = "";
        const ctx = c.getContext("2d");
        ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
        return [c, ctx];
    }

    private setupWireOverlay(): void {
        [this.wireOverlay, this.wireOverlayCtx] = this.makeOverlay(this.wireOverlay);
    }

    private drawWirePreview(): void {
        const ctx = this.wireOverlayCtx;
        const plan = this.wirePlan;
        if (ctx == null || this.wireOverlay == null || plan == null)
            return;
        const w = this.wireOverlay.clientWidth, h = this.wireOverlay.clientHeight;
        ctx.clearRect(0, 0, w, h);
        const pts = [plan.start, ...plan.elbows, this.wireEnd];
        const hasLength = pts.some((p, i) => i > 0 && (p.x !== pts[i - 1].x || p.y !== pts[i - 1].y));
        ctx.save();
        if (hasLength) {
            ctx.strokeStyle = "#0a84ff";
            ctx.lineWidth = 2;
            ctx.setLineDash([7, 5]);
            ctx.beginPath();
            pts.forEach((p, i) => {
                const x = this.hit.toScreenX(p.x), y = this.hit.toScreenY(p.y);
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            });
            ctx.stroke();
            ctx.setLineDash([]);
        }
        // dots: start, elbows, current end
        ctx.fillStyle = "#0a84ff";
        const dot = (p: GridPoint, r: number) => {
            ctx.beginPath();
            ctx.arc(this.hit.toScreenX(p.x), this.hit.toScreenY(p.y), r, 0, Math.PI * 2);
            ctx.fill();
        };
        dot(plan.start, 3);
        for (const p of plan.elbows)
            dot(p, 4);
        if (hasLength)
            dot(this.wireEnd, 3);
        ctx.restore();
    }

    private hideWireOverlay(): void {
        if (this.wireOverlay != null) {
            this.wireOverlay.style.display = "none";
            this.wireOverlayCtx?.clearRect(0, 0, this.wireOverlay.width, this.wireOverlay.height);
        }
    }

    // ---- box selection (edit mode): long-press empty canvas, then drag ----

    private beginBoxSelect(): void {
        this.gesture = "selectBox";
        this.app.mouse.clearSelection();
        this.host.hideSelectionBar();
        const gx = this.hit.toGridX(this.canvasX(this.startX));
        const gy = this.hit.toGridY(this.canvasY(this.startY));
        this.selAnchor = { x: gx, y: gy };
        this.selCurrent = { x: gx, y: gy };
        this.selCount = 0;
        this.setupSelOverlay();
        this.drawSelRect();
        navigator.vibrate?.(10);
    }

    private setupSelOverlay(): void {
        [this.selOverlay, this.selOverlayCtx] = this.makeOverlay(this.selOverlay);
    }

    private drawSelRect(): void {
        const ctx = this.selOverlayCtx;
        if (ctx == null || this.selOverlay == null)
            return;
        const w = this.selOverlay.clientWidth, h = this.selOverlay.clientHeight;
        ctx.clearRect(0, 0, w, h);
        const x1 = this.hit.toScreenX(Math.min(this.selAnchor.x, this.selCurrent.x));
        const y1 = this.hit.toScreenY(Math.min(this.selAnchor.y, this.selCurrent.y));
        const x2 = this.hit.toScreenX(Math.max(this.selAnchor.x, this.selCurrent.x));
        const y2 = this.hit.toScreenY(Math.max(this.selAnchor.y, this.selCurrent.y));
        ctx.save();
        ctx.fillStyle = "rgba(10, 132, 255, 0.08)";
        ctx.strokeStyle = "#0a84ff";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.rect(x1, y1, Math.max(x2 - x1, 1), Math.max(y2 - y1, 1));
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    }

    private hideSelOverlay(): void {
        if (this.selOverlay != null) {
            this.selOverlay.style.display = "none";
            this.selOverlayCtx?.clearRect(0, 0, this.selOverlay.width, this.selOverlay.height);
        }
    }

    // ---- selection actions (the action bar) ----

    private selectedElms(): CircuitElm[] {
        return this.app.ui.elmList.filter((ce: CircuitElm) => ce.isSelected());
    }

    // bounding box of a set of elements, in grid coordinates
    private static unionBox(elms: CircuitElm[]): { x: number; y: number; width: number; height: number } | null {
        let box: { x: number; y: number; x2: number; y2: number } | null = null;
        for (const ce of elms) {
            const bb = ce.boundingBox;
            if (bb == null)
                continue;
            if (box == null)
                box = { x: bb.x, y: bb.y, x2: bb.x + bb.width, y2: bb.y + bb.height };
            else {
                box.x = Math.min(box.x, bb.x);
                box.y = Math.min(box.y, bb.y);
                box.x2 = Math.max(box.x2, bb.x + bb.width);
                box.y2 = Math.max(box.y2, bb.y + bb.height);
            }
        }
        return box == null ? null : { x: box.x, y: box.y, width: box.x2 - box.x, height: box.y2 - box.y };
    }

    // the same, but from the elements' own coordinates (x, y, x2, y2) instead
    // of their bounding boxes, so it stays right for elements that have not
    // been drawn yet (their bounding boxes are still the narrow ones from
    // construction; see copySelection)
    private static postsBox(elms: CircuitElm[]): { x: number; y: number; x2: number; y2: number } | null {
        let box: { x: number; y: number; x2: number; y2: number } | null = null;
        for (const ce of elms) {
            const x1 = Math.min(ce.x, ce.x2), y1 = Math.min(ce.y, ce.y2);
            const x2 = Math.max(ce.x, ce.x2), y2 = Math.max(ce.y, ce.y2);
            if (box == null)
                box = { x: x1, y: y1, x2, y2 };
            else {
                box.x = Math.min(box.x, x1);
                box.y = Math.min(box.y, y1);
                box.x2 = Math.max(box.x2, x2);
                box.y2 = Math.max(box.y2, y2);
            }
        }
        return box;
    }

    // Duplicate the selection and move the copies beside the originals, one
    // grid clear of them, so they never land on top of what they copy.
    // (doPaste() on its own puts them at the circuit's edge.) The paste is
    // asynchronous, so the move has to wait for it to finish.
    async copySelection(): Promise<void> {
        const sel = this.selectedElms();
        if (sel.length === 0) {
            this.host.hideSelectionBar();
            return;
        }
        const orig = TouchController.unionBox(sel);
        try {
            this.app.commands.setMenuSelection();
            await this.app.commands.doPaste(this.app.commands.copyOfSelectedElms());
            const copies = this.selectedElms();
            if (orig != null && copies.length > 0) {
                // A fresh paste has not been drawn yet, so the copies' bounding
                // boxes are still the narrow ones from construction (elements
                // widen them in draw()). The copies are exact duplicates of
                // the selection, though, so their true box is the originals'
                // box translated by the same offset as their posts.
                const origPosts = TouchController.postsBox(sel);
                const copyPosts = TouchController.postsBox(copies);
                if (origPosts != null && copyPosts != null) {
                    const dx0 = copyPosts.x - origPosts.x, dy0 = copyPosts.y - origPosts.y;
                    const right: [number, number] = [orig.width + TouchController.GRID - dx0, -dy0];
                    const down: [number, number] = [-dx0, orig.height + TouchController.GRID - dy0];
                    const shift = copies.every(ce => ce.allowMove(right[0], right[1])) ? right
                        : copies.every(ce => ce.allowMove(down[0], down[1])) ? down : null;
                    if (shift != null) {
                        for (const ce of copies)
                            ce.move(shift[0], shift[1]);
                        this.app.needAnalyze();
                    }
                }
            }
        } finally {
            this.host.hideSelectionBar();
            this.app.repaint();
        }
    }

    // Delete the selection. doDelete() pushes undo, so the edit bar's Undo
    // brings the elements back.
    deleteSelection(): void {
        if (this.selectedElms().length === 0) {
            this.host.hideSelectionBar();
            return;
        }
        this.app.commands.doDelete(true);
        this.host.hideSelectionBar();
        this.app.repaint();
    }

    cancelSelection(): void {
        this.app.mouse.clearSelection();
        this.host.hideSelectionBar();
        this.app.repaint();
    }

    // ---- place mode ----

    private beginPlace(clientX: number, clientY: number): void {
        const cls = this.host.placeClass;
        if (cls == null || this.isReadOnly())
            return;
        this.gesture = "place";
        this.placeCount = this.app.ui.elmList.length;
        const m = this.app.mouse;
        // start "off" the finger, so the first move is past MouseManager's drag threshold
        m.beginToolbarDrag(cls, clientX - 10, clientY - 10);
        m.toolbarDragMove(clientX, clientY, this.host.placeVertical);
    }

    private endPlace(clientX: number, clientY: number): void {
        const m = this.app.mouse;
        // the class may still have been loading at touchstart
        if (m.dragElm == null)
            m.toolbarDragMove(clientX, clientY, this.host.placeVertical);
        m.toolbarDragEnd(clientX, clientY);
        const list = this.app.ui.elmList;
        const created = list.length > this.placeCount ? list[list.length - 1] : null;
        this.host.onPlaced(created);
    }
}
