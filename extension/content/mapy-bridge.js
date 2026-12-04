/*
 * Runs in the mapy.com page itself (MAIN world) so it can read the route the
 * planner currently shows, whether it was clicked together, opened from
 * "Moje Mapy" or from a share link (/s/...). It builds the same GPX export
 * parameters as mapy.com's own Export button (function w() in userweb.js) and
 * hands them to the extension's content script via window.postMessage.
 * On request it also describes the saved "Moje Mapy" path whose detail panel
 * is open (e.g. an imported GPX), which the planner state does not cover.
 */
(() => {
  function currentRoute() {
    const t = window.Mapy?.CML?.state?.route;
    const rd = t?.responseData?.[t.index];
    if (!t || !Array.isArray(t.items) || t.items.length < 2 || !rd) return null;

    const p = t.params || {};
    const e = { rp_c: [p.criterion], xc: [p.excludeCountries ?? "[]"] };
    const rg = [];
    const rs = [];
    const ri = [];
    for (const a of t.items) {
      if (!a.geometry) return null;
      rg.push(a.geometry);
      rs.push(a.source || "");
      ri.push(a.source !== "coor" && a.id ? a.id : "");
      if (a.tripData?.[t.index]) {
        e.tp_c = [p.tripCriterion];
        if (p.waypoints) e.tp_w = [p.waypoints];
        e.tp_i = [p.tripIndex];
      }
    }
    e.rg = rg;
    e.rs = rs;
    e.ri = ri;
    if (p.useTraffic) e.rut = [1];
    const rbf = [];
    if (p.avoidHighways) rbf.push("ah");
    if (!p.avoidFerries) rbf.push("alf");
    if (p.allowViaFerrata) rbf.push("avf");
    if (rbf.length) e.rbf = rbf;
    if (rd.routeId) e.route_id = [rd.routeId];
    else if (rd.routeWaypoints) e.rp_aw = [rd.routeWaypoints];

    return {
      params: JSON.parse(JSON.stringify(e)),
      title: t.likeData?.usertitle || "",
      criterion: p.criterion,
      // The clicked points (start, via points, end) with their names; the
      // GPX export leaves them out. Free map clicks have source "coor".
      points: t.items.map((a) => ({
        geometry: a.geometry,
        source: a.source || "",
        title: a.usertitle || a.title || "",
      })),
      km: typeof rd.totalLength === "number" ? rd.totalLength / 1000 : null,
    };
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.garsync !== "getRoute") return;
    let route = null;
    try {
      route = currentRoute();
    } catch {
      route = null;
    }
    window.postMessage({ garsync: "route", id: event.data.id, route }, location.origin);
  });

  /**
   * Describes the saved path currently shown in mapy.com's "path" detail
   * component. The planner state may still hold another route at that moment,
   * so this reads the component's own data only.
   *
   * @returns {{id: string, title: string, km: (number|null), trackType: string}|null}
   *   The open path item, or null when no saved path is shown.
   */
  function currentItem() {
    const c = window.Mapy?.getComponent?.("path");
    const d = c?._data;
    if (!c?.isActive?.() || d?.type !== "path" || !d.id) return null;

    return {
      id: String(d.id),
      title: d.usertitle || d.title || "",
      km: typeof d.data?.info?.totalLength === "number" ? d.data.info.totalLength / 1000 : null,
      trackType: d.data?.info?.trackType || "",
    };
  }

  /**
   * Answers the content script's "getItem" request with an "item" message
   * carrying the open path item, or null when there is none or reading fails.
   *
   * @param {MessageEvent} event Message posted to the page window.
   */
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.garsync !== "getItem") return;
    let item = null;
    try {
      item = currentItem();
    } catch {
      item = null;
    }
    window.postMessage({ garsync: "item", id: event.data.id, item }, location.origin);
  });
})();
