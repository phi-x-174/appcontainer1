const ICONS = {
  folder: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M1 3.5A1.5 1.5 0 0 1 2.5 2h3.379a1.5 1.5 0 0 1 1.06.44l1.122 1.12A1.5 1.5 0 0 0 9.12 4h4.38A1.5 1.5 0 0 1 15 5.5v7A1.5 1.5 0 0 1 13.5 14h-11A1.5 1.5 0 0 1 1 12.5v-9z"/></svg>',
  'folder-open': '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 4a1 1 0 0 1 1-1h3.7a1 1 0 0 1 .6.2l1.4 1.05a1 1 0 0 0 .6.2H13.5a1 1 0 0 1 .98 1.2l-1.23 5.6A1.5 1.5 0 0 1 11.8 13H2.5A1.5 1.5 0 0 1 1 11.5V4h1z"/></svg>',
  chevron: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M6 3l5 5-5 5V3z"/></svg>',
  file: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 1.5A1.5 1.5 0 0 1 5.5 0h4l4 4v10.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 4 14.5v-13z"/></svg>',
  image: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M0 2.5A1.5 1.5 0 0 1 1.5 1h13A1.5 1.5 0 0 1 16 2.5v11a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 0 13.5v-11zm4 2a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm-2 7h12l-4-5-3 4-2-2-3 3z"/></svg>',
  video: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M0 3.5A1.5 1.5 0 0 1 1.5 2h9a1.5 1.5 0 0 1 1.5 1.5v2.09l3.5-2.08v8.98L12 10.41v2.09a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 0 12.5v-9z"/></svg>',
  audio: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 1v10.2a3 3 0 1 1-2-2.83V3h6V1H8z"/></svg>',
  pdf: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 1.5A1.5 1.5 0 0 1 5.5 0h4l4 4v10.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 4 14.5v-13zm2 7v1.5h1V9h.5A1.5 1.5 0 1 0 7 6H5.5v.5H6v2zM10 6h1.5A1.5 1.5 0 0 1 13 7.5v.75A1.75 1.75 0 0 1 11.25 10H10V6zm1.5 3V7H11v2h.5z"/></svg>',
  archive: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M2 3h12v2H2V3zm0 3h12v9H2V6zm5 2v2h2V8H7z"/></svg>',
  edit: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M12.146 1.146a.5.5 0 0 1 .708 0l2 2a.5.5 0 0 1 0 .708l-9 9a.5.5 0 0 1-.217.124l-4 1a.5.5 0 0 1-.606-.606l1-4a.5.5 0 0 1 .124-.217l9-9z"/></svg>',
  delete: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6zM14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1z"/></svg>',
  refresh: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2v1z"/><path d="M8 4.466V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384L8.41 4.658A.25.25 0 0 1 8 4.466z"/></svg>',
  close: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4.646 4.646a.5.5 0 0 1 .708 0L8 7.293l2.646-2.647a.5.5 0 0 1 .708.708L8.707 8l2.647 2.646a.5.5 0 0 1-.708.708L8 8.707l-2.646 2.647a.5.5 0 0 1-.708-.708L7.293 8 4.646 5.354a.5.5 0 0 1 0-.708z"/></svg>',
  check: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/></svg>',
  gear: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 4.75a3.25 3.25 0 1 0 0 6.5 3.25 3.25 0 0 0 0-6.5zM5.75 8a2.25 2.25 0 1 1 4.5 0 2.25 2.25 0 0 1-4.5 0z"/><path d="M9.8 1.3c-.5-1.7-2.9-1.7-3.4 0l-.1.4a.8.8 0 0 1-1.2.5l-.4-.2c-1.5-.8-3.2.9-2.4 2.4l.2.4a.8.8 0 0 1-.5 1.2l-.4.1c-1.7.5-1.7 2.9 0 3.4l.4.1a.8.8 0 0 1 .5 1.2l-.2.4c-.8 1.5.9 3.2 2.4 2.4l.4-.2a.8.8 0 0 1 1.2.5l.1.4c.5 1.7 2.9 1.7 3.4 0l.1-.4a.8.8 0 0 1 1.2-.5l.4.2c1.5.8 3.2-.9 2.4-2.4l-.2-.4a.8.8 0 0 1 .5-1.2l.4-.1c1.7-.5 1.7-2.9 0-3.4l-.4-.1a.8.8 0 0 1-.5-1.2l.2-.4c.8-1.5-.9-3.2-2.4-2.4l-.4.2a.8.8 0 0 1-1.2-.5l-.1-.4z"/></svg>',
  grid: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M1 2.5A1.5 1.5 0 0 1 2.5 1h3A1.5 1.5 0 0 1 7 2.5v3A1.5 1.5 0 0 1 5.5 7h-3A1.5 1.5 0 0 1 1 5.5v-3zm8 0A1.5 1.5 0 0 1 10.5 1h3A1.5 1.5 0 0 1 15 2.5v3A1.5 1.5 0 0 1 13.5 7h-3A1.5 1.5 0 0 1 9 5.5v-3zM1 10.5A1.5 1.5 0 0 1 2.5 9h3A1.5 1.5 0 0 1 7 10.5v3A1.5 1.5 0 0 1 5.5 15h-3A1.5 1.5 0 0 1 1 13.5v-3zm8 0A1.5 1.5 0 0 1 10.5 9h3A1.5 1.5 0 0 1 15 10.5v3A1.5 1.5 0 0 1 13.5 15h-3A1.5 1.5 0 0 1 9 13.5v-3z"/></svg>',
  list: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M2.5 12a.5.5 0 0 1 .5-.5h10a.5.5 0 0 1 0 1H3a.5.5 0 0 1-.5-.5zm0-4a.5.5 0 0 1 .5-.5h10a.5.5 0 0 1 0 1H3a.5.5 0 0 1-.5-.5zm0-4a.5.5 0 0 1 .5-.5h10a.5.5 0 0 1 0 1H3a.5.5 0 0 1-.5-.5z"/></svg>',
  import: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z"/><path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708l3 3z"/></svg>',
  success: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0zm-3.97-3.03a.75.75 0 0 0-1.08.022L7.477 9.417 5.384 7.323a.75.75 0 0 0-1.06 1.06l2.625 2.626a.75.75 0 0 0 1.08-.022l4.043-5.057a.75.75 0 0 0-.011-1.057z"/></svg>',
  error: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M16 8A8 8 0 1 1 0 8a8 8 0 0 1 16 0zM8 4a.9.9 0 0 0-.9 1l.35 3.507a.553.553 0 0 0 1.1 0L8.9 5A.9.9 0 0 0 8 4zm.002 6a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/></svg>',
  warning: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M7 14H1.064a.752.752 0 0 1-.648-1.122L7.354.56a.753.753 0 0 1 1.294 0l6.938 12.318A.752.752 0 0 1 14.938 14H7zM8 5.5a.9.9 0 0 0-.9 1l.35 3.507a.553.553 0 0 0 1.1 0L8.9 6.5A.9.9 0 0 0 8 5.5zm.002 6a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/></svg>',
  info: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M8 16A8 8 0 1 0 8 0a8 8 0 0 0 0 16zm.93-9.412-1 4.705c-.07.34.029.533.304.533.194 0 .487-.07.686-.246l-.088.416c-.287.346-.92.598-1.465.598-.703 0-1.002-.422-.808-1.319l.738-3.468c.064-.293.006-.399-.287-.47l-.451-.081.082-.381 2.29-.287zM8 5.5a1 1 0 1 1 0-2 1 1 0 0 1 0 2z"/></svg>',
};

/** Returns a <span class="icon"> wrapping the SVG. */
export function icon(name, className = 'icon') {
  const span = document.createElement('span');
  span.className = className;
  span.setAttribute('aria-hidden', 'true');
  // Closed-set lookup. innerHTML is safe iff `name` resolves to a hardcoded
  // SVG string in the ICONS table above; fall back to 'file' if not.
  const key = Object.prototype.hasOwnProperty.call(ICONS, name) ? name : 'file';
  span.innerHTML = ICONS[key];
  return span;
}

export function iconHTML(name) {
  const key = Object.prototype.hasOwnProperty.call(ICONS, name) ? name : 'file';
  return ICONS[key];
}
