/**
 * Paint order for the canvas overlays that can cover each other. Both numbers live here because the failure they prevent is two
 * components each holding their own value: the pin panel and the floating bar were both at 25, and since the bar is rendered after the
 * panel, the bar painted over it and swallowed every row below its top edge.
 *
 * The panel is strictly above the bar. On a canvas too short to clear the bar the panel takes the whole canvas by design, so it has to
 * paint over it; hiding the bar instead would take away the button that opened the panel and change the bar for every other control.
 */
export const CANVAS_BAR_Z = 25;
export const PIN_PANEL_Z = CANVAS_BAR_Z + 1;
