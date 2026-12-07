"use client";
import { useEffect } from "react";
import Image from "next/image";

const P = {
  board: "M4 6h16v10H4zM8 20h8M12 16v4",
  users: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6M21 19v-1a4 4 0 0 0-3-3.9M16 4.1a3 3 0 0 1 0 5.8",
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "M6 6l12 12M18 6 6 18",
  building: "M5 21V4h9v17M14 9h5v12M9 8h1M9 12h1M9 16h1M3 21h18",
  pause: "M8 5v14M16 5v14",
  play: "M7 4l13 8-13 8z",
  plus: "M12 5v14M5 12h14",
  out: "M9 21H5V3h4M16 17l5-5-5-5M21 12H9",
  wallet: "M3 7a2 2 0 0 1 2-2h13v4M3 7v10a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2M16 14h2",
  file: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  box: "M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 12l2-1-1-3-2 .5-1.5-1.5.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L6 8.5 4 8l-1 3 2 1v2l-2 1 1 3 2-.5L7.5 19l-.5 2 3 1 1-2h2l1 2 3-1-.5-2 1.5-1.5 2 .5 1-3-2-1z",
  alert: "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0",
  mobile: "M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM11 18h2",
  desktop: "M4 4h16v12H4zM2 20h20M9 16v4M15 16v4",
  video: "M15 10l5-3v10l-5-3M4 6h11v12H4z",
  download: "M12 3v12m0 0 5-5m-5 5-5-5M4 17v4h16v-4",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z",
  trash: "M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6",
  key: "M21 2l-2 2m-7.6 7.6a5 5 0 1 1-7.1 7.1 5 5 0 0 1 7.1-7.1Zm0 0L15 8m0 0 3 3m-3-3 3-3",
  login: "M10 17l5-5-5-5m5 5H3m9-9h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  eyeOff: "m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a14.8 14.8 0 0 1-3.1 3.9M6.2 6.2C3.5 8.1 2 12 2 12s3.5 7 10 7a10.7 10.7 0 0 0 3-.4",
};
export const Icon = ({ n, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
);
export const BrandLogo = ({ size = 40, className = "brand-logo" }) => (
  <Image src="/icon.png" alt="Gaming Zone logo" width={size} height={size} className={className} />
);

export function Modal({ title, onClose, children, foot }) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);
  useEffect(() => { const h = (e) => e.key === "Escape" && onClose(); window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h); }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="modal-close" type="button" onClick={onClose} aria-label="Close dialog"><Icon n="close" size={18} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {foot && <div className="modal-foot">{foot}</div>}
      </div>
    </div>
  );
}
export const PageHead = ({ title, sub, children }) => (
  <header className="page-head"><div><h1>{title}</h1><p>{sub}</p></div><div className="head-actions">{children}</div></header>
);
export const Avatar = ({ name }) => { const h = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) * 47 % 360; return <span className="avatar" style={{ background: `linear-gradient(135deg,hsl(${h} 75% 52%),hsl(${(h + 50) % 360} 80% 60%))`, color: "#fff" }}>{name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</span>; };

export function TableEnhancer() {
  useEffect(() => {
    const enhance = () => {
      document.querySelectorAll(".panel table").forEach((table) => {
        const panel = table.closest(".panel");
        if (!panel) return;
        if (typeof table._refreshTableEnhancer === "function") {
          table._refreshTableEnhancer();
          return;
        }

        const toolbar = document.createElement("div");
        toolbar.className = "table-tools";

        const searchWrap = document.createElement("div");
        searchWrap.className = "table-search";
        const searchIcon = document.createElement("span");
        searchIcon.className = "table-search-icon";
        searchIcon.setAttribute("aria-hidden", "true");
        searchIcon.textContent = "\u2315";
        const search = document.createElement("input");
        search.type = "search";
        search.placeholder = "Search table...";
        search.setAttribute("aria-label", "Search table");
        searchWrap.append(searchIcon, search);

        const filter = document.createElement("select");
        filter.className = "table-filter";
        filter.setAttribute("aria-label", "Filter table");
        const all = document.createElement("option");
        all.value = "";
        all.textContent = "All statuses";
        filter.append(all);

        const count = document.createElement("span");
        count.className = "table-count";

        const pagination = document.createElement("div");
        pagination.className = "table-pagination";
        const pageSize = document.createElement("select");
        pageSize.className = "table-page-size";
        pageSize.setAttribute("aria-label", "Rows per page");
        [10, 25, 50].forEach((size) => {
          const option = document.createElement("option");
          option.value = String(size);
          option.textContent = `${size} per page`;
          pageSize.append(option);
        });
        const previous = document.createElement("button");
        previous.type = "button";
        previous.className = "table-page-button";
        previous.textContent = "Previous";
        const pageLabel = document.createElement("span");
        pageLabel.className = "table-page-label";
        const next = document.createElement("button");
        next.type = "button";
        next.className = "table-page-button";
        next.textContent = "Next";

        toolbar.append(searchWrap, filter, count);
        pagination.append(pageSize, previous, pageLabel, next);
        table.parentElement.insertBefore(pagination, table.nextSibling);
        table.parentElement.insertBefore(toolbar, table);

        let rows = [];
        let currentPage = 1;
        let rowsPerPage = Number(pageSize.value);
        const apply = () => {
          rows = Array.from(table.querySelectorAll("tbody tr"));
          const query = search.value.trim().toLowerCase();
          const selected = filter.value;
          const dataRows = rows.filter((row) => !row.querySelector(".empty"));
          const matchedRows = dataRows.filter((row) => {
            const matchesSearch = !query || row.textContent.toLowerCase().includes(query);
            const badge = row.querySelector(".badge");
            const matchesFilter = !selected || badge?.textContent.trim() === selected;
            return matchesSearch && matchesFilter;
          });

          const totalPages = Math.max(1, Math.ceil(matchedRows.length / rowsPerPage));
          currentPage = Math.min(currentPage, totalPages);
          const start = (currentPage - 1) * rowsPerPage;
          const end = Math.min(start + rowsPerPage, matchedRows.length);
          const visibleRows = new Set(matchedRows.slice(start, end));

          rows.forEach((row) => {
            row.hidden = dataRows.length > 0
              ? !visibleRows.has(row)
              : false;
          });

          const resultText = matchedRows.length
            ? `Showing ${start + 1}–${end} of ${matchedRows.length} results`
            : "Showing 0 results";
          if (count.textContent !== resultText) count.textContent = resultText;
          const labelText = `Page ${currentPage} of ${totalPages}`;
          if (pageLabel.textContent !== labelText) pageLabel.textContent = labelText;
          previous.disabled = currentPage <= 1;
          next.disabled = currentPage >= totalPages;
        };

        const refreshFilters = () => {
          rows = Array.from(table.querySelectorAll("tbody tr"));
          const values = new Set();
          const signatureParts = [];
          rows.forEach((row) => {
            row.querySelectorAll(".badge").forEach((badge) => {
              const value = badge.textContent.trim();
              if (value) values.add(value);
            });
            signatureParts.push(row.textContent.trim());
          });
          const signature = JSON.stringify([signatureParts, Array.from(values)]);
          if (table._enhancerSignature === signature) {
            apply();
            return;
          }
          table._enhancerSignature = signature;

          const current = filter.value;
          filter.replaceChildren(all);
          values.forEach((value) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = value;
            filter.append(option);
          });
          if (values.has(current)) filter.value = current;
          apply();
        };

        search.addEventListener("input", () => { currentPage = 1; apply(); });
        filter.addEventListener("change", () => { currentPage = 1; apply(); });
        pageSize.addEventListener("change", () => {
          rowsPerPage = Number(pageSize.value);
          currentPage = 1;
          apply();
        });
        previous.addEventListener("click", () => { currentPage--; apply(); });
        next.addEventListener("click", () => { currentPage++; apply(); });
        refreshFilters();
        table._refreshTableEnhancer = refreshFilters;
      });
    };

    enhance();
    const observer = new MutationObserver(enhance);
    observer.observe(document.querySelector("main") || document.body, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
