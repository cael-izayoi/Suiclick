/* Карточки архива: содержимое приходит из SQLite через сервер. */
const archiveContainer = document.getElementById("archive");
const archiveRows = [];

function showArchive(entries) {
  let branch = "";
  let list;
  entries.forEach(entry => {
    if (entry.branch !== branch) {
      branch = entry.branch;
      const heading = document.createElement("h3");
      heading.className = "archive-branch";
      heading.textContent = branch;
      list = document.createElement("div");
      list.className = "list";
      archiveContainer.append(heading, list);
    }
    const card = document.createElement("article");
    card.className = "archive-entry";
    const button = document.createElement("button");
    button.type = "button";
    button.className = "item";
    const name = document.createElement("span"); name.className = "name"; name.textContent = entry.title;
    const cost = document.createElement("span"); cost.className = "cost"; cost.textContent = entry.price + " пыли";
    button.append(name, cost);
    const content = document.createElement("div"); content.className = "item static done";
    const title = document.createElement("span"); title.className = "name"; title.textContent = entry.title;
    const text = document.createElement("p"); text.className = "desc"; text.textContent = entry.body;
    const link = document.createElement("a"); link.href = entry.url; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = "Источник ↗";
    content.append(title, text, link);
    button.addEventListener("click", () => { if (Game.unlockArchive(entry)) { render(); saveProgress(); } });
    card.append(button, content); list.append(card);
    archiveRows.push({ entry, button, content });
  });
}
