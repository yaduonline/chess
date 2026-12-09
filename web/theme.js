/* Apply the saved theme before first paint so a dark-theme visitor never sees a white flash. "system" stores nothing and lets the CSS media query decide. Kept as an external file so the CSP can forbid inline scripts. */
(function(){try{var t=localStorage.getItem("theme");if(t==="dark"||t==="light")document.documentElement.setAttribute("data-theme",t);}catch(e){}})();
/* A link to one question (page#q-...) opens that answer, which sits in a closed <details>. */
(function(){function go(){var h=location.hash.slice(1),d;if(!h)return;try{d=document.getElementById(decodeURIComponent(h));}catch(e){return;}if(d&&d.tagName==="DETAILS"){d.open=true;d.scrollIntoView();}}document.addEventListener("DOMContentLoaded",go);window.addEventListener("hashchange",go);})();
