/**
 * UI helpers — Pure DOM rendering and formatting utilities.
 */
(function () {
  function escapeHtml(value) {
    const div = document.createElement("div");
    div.textContent = value == null ? "" : String(value);
    return div.innerHTML;
  }

  function formatRelativeDate(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    const diffMs = Date.now() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);

    if (diffMin < 1) return "Just now";
    if (diffMin < 60) return `${diffMin}m ago`;

    const diffHours = Math.floor(diffMin / 60);
    if (diffHours < 24) return `${diffHours}h ago`;

    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;

    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: date.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
    });
  }

  function renderNotesGrid(container, notes, rolesMap = {}) {
    container.innerHTML = notes
      .map((note) => {
        const hasContent = Boolean(note.content && note.content.trim());
        const contentHtml = hasContent
          ? `<p class="note-excerpt">${escapeHtml(note.content)}</p>`
          : `<p class="note-excerpt is-empty">No content</p>`;

        const ownerRole = rolesMap[note.user_id] || "";
        const roleBadgeHtml = ownerRole
          ? `<span class="role-badge role-${escapeHtml(ownerRole)}">${escapeHtml(ownerRole)}</span>`
          : "";

        return `
          <article class="note-card" data-note-id="${escapeHtml(note.id)}">
            <div class="note-card-body" data-action="edit" role="button" tabindex="0" aria-label="Edit ${escapeHtml(note.title)}">
              <div class="note-card-header">
                <h3 class="note-title">${escapeHtml(note.title)}</h3>
                ${roleBadgeHtml}
              </div>
              ${contentHtml}
            </div>
            <footer class="note-card-footer">
              <span class="note-date">${escapeHtml(formatRelativeDate(note.created_at || note.updated_at))}</span>
              <div class="note-actions">
                <button class="btn btn-ghost btn-sm" type="button" data-action="edit">Edit</button>
                <button class="btn btn-danger-ghost btn-sm" type="button" data-action="delete">Delete</button>
              </div>
            </footer>
          </article>
        `;
      })
      .join("");
  }

  function renderRolesTable(tbody, roles) {
    if (!roles || roles.length === 0) {
      tbody.innerHTML = `<tr><td colspan="2" style="color: var(--text-muted);">No role assignments found yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = roles
      .map(
        (entry) => `
          <tr>
            <td><code class="inline-code">${escapeHtml(entry.user_id)}</code></td>
            <td><span class="role-badge role-${escapeHtml(entry.role)}">${escapeHtml(entry.role)}</span></td>
          </tr>
        `
      )
      .join("");
  }

  function showToast(message, type = "info") {
    const container = document.getElementById("toast-container");
    if (!container) return;

    const toast = document.createElement("div");
    toast.className = "toast" + (type === "error" ? " is-error" : "");
    toast.textContent = message;
    container.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add("is-visible");
    });

    setTimeout(() => {
      toast.classList.remove("is-visible");
      toast.addEventListener("transitionend", () => toast.remove(), { once: true });
    }, 2600);
  }

  window.UI = {
    escapeHtml,
    formatRelativeDate,
    renderNotesGrid,
    renderRolesTable,
    showToast,
  };
})();
