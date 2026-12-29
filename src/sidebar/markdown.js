/**
 * Vibe Browser - mini rendu Markdown
 * Rendu autonome : aucune dépendance, aucun eval, aucun script distant (CSP).
 * Sous-ensemble GFM : titres, listes (imbriquées, cases à cocher), tableaux,
 * citations, règles, blocs de code ``` et ~~~, code en ligne, gras, italique,
 * barré, liens et URL automatiques. Le HTML du modèle est toujours échappé.
 */
(function (global) {
  'use strict';

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  }

  function safeUrl(raw) {
    var u = String(raw || '').trim();
    if (/^(https?:\/\/|mailto:)/i.test(u)) return u;
    return null;
  }

  // ---------- en ligne ----------

  function renderInline(text) {
    var tokens = [];
    function stash(html) {
      tokens.push(html);
      return '\u0000' + (tokens.length - 1) + '\u0000';
    }

    // 1. code en ligne `...` (les barres d'échappement ne comptent pas de code)
    var out = '';
    var i = 0;
    while (i < text.length) {
      var tick = text.indexOf('`', i);
      if (tick === -1) { out += text.slice(i); break; }
      out += text.slice(i, tick);
      var run = 0;
      while (text[tick + run] === '`') run++;
      var delim = new Array(run + 1).join('`');
      var close = -1;
      var from = tick + run;
      while (true) {
        var candidate = text.indexOf(delim, from);
        if (candidate === -1) break;
        var before = text[candidate - 1];
        var after = text[candidate + run];
        if (before !== '`' && after !== '`') { close = candidate; break; }
        from = candidate + run;
        while (text[from] === '`') from++;
      }
      if (close === -1) { out += delim; i = tick + run; continue; }
      var code = text.slice(tick + run, close);
      if (code.length > 1 && code.charAt(0) === ' ' && code.charAt(code.length - 1) === ' ') {
        code = code.slice(1, -1);
      }
      out += stash('<code>' + escapeHtml(code) + '</code>');
      i = close + run;
    }
    text = out;

    // 2. liens [texte](url) et images ![alt](url) -> lien (pas de chargement distant)
    text = text.replace(/!?\[([^\]]*)\]\(([^)\s]+)\)/g, function (match, label, url) {
      var href = safeUrl(url);
      var shown = escapeHtml(label || url);
      if (!href) return label || '';
      return stash('<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">' + shown + '</a>');
    });

    // 3. échapper tout le HTML restant
    text = escapeHtml(text);

    // 4. URL nues
    text = text.replace(/https?:\/\/[^\s<>"']+/g, function (u) {
      var trail = '';
      var m = /[.,;:!?)\]]+$/.exec(u);
      if (m) { trail = m[0]; u = u.slice(0, -trail.length); }
      return stash('<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + u + '</a>') + trail;
    });

    // 5. emphase
    text = text.replace(/\*\*(?=\S)([\s\S]*?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__(?=\S)([\s\S]*?)__/g, '<strong>$1</strong>');
    text = text.replace(/~~(?=\S)([\s\S]*?)~~/g, '<del>$1</del>');
    text = text.replace(/\*(?=\S)([^*\n]*?)\*/g, '<em>$1</em>');
    text = text.replace(/(^|[^\w])_(?=\S)([^_\n]*?)_(?=[^\w]|$)/g, '$1<em>$2</em>');

    // 6. réinjecter les jetons (boucle : un libellé de lien peut contenir un jeton)
    var guard = 0;
    while (/\u0000\d+\u0000/.test(text) && guard++ < 20) {
      text = text.replace(/\u0000(\d+)\u0000/g, function (m, n) { return tokens[Number(n)] || ''; });
    }
    return text;
  }

  // ---------- blocs ----------

  var FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/;
  var HR = /^\s{0,3}(?:([-*_])\s*){3,}$/;
  var HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
  var LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
  var TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/;

  function renderBlocks(lines, depth) {
    if (depth > 8) return '<p>' + escapeHtml(lines.join('\n')).replace(/\n/g, '<br>') + '</p>';
    var html = [];
    var para = [];
    var i = 0;
    var n = lines.length;

    function flushPara() {
      if (!para.length) return;
      html.push('<p>' + renderInline(para.join('\n')).replace(/\n/g, '<br>') + '</p>');
      para = [];
    }

    while (i < n) {
      var line = lines[i];

      if (/^\s*$/.test(line)) { flushPara(); i++; continue; }

      // bloc de code
      var fm = FENCE.exec(line);
      if (fm) {
        flushPara();
        var fence = fm[1];
        var fchar = fence.charAt(0);
        var flen = fence.length;
        var lang = fm[2] || '';
        var closer = new RegExp('^\\s{0,3}' + (fchar === '`' ? '`' : '~') + '{' + flen + ',}\\s*$');
        var codeLines = [];
        i++;
        while (i < n) {
          if (closer.test(lines[i])) { i++; break; }
          codeLines.push(lines[i]);
          i++;
        }
        html.push('<pre><code' + (lang ? ' class="language-' + escapeHtml(lang) + '"' : '') + '>' +
          escapeHtml(codeLines.join('\n')) + '</code></pre>');
        continue;
      }

      // titre
      var hm = HEADING.exec(line);
      if (hm) {
        flushPara();
        var lvl = hm[1].length;
        html.push('<h' + lvl + '>' + renderInline(hm[2]) + '</h' + lvl + '>');
        i++;
        continue;
      }

      // séparateur
      if (HR.test(line) && line.indexOf('|') === -1) {
        flushPara();
        html.push('<hr>');
        i++;
        continue;
      }

      // tableau
      if (line.indexOf('|') !== -1 && i + 1 < n && TABLE_SEP.test(lines[i + 1])) {
        flushPara();
        var cells = function (row) {
          var r = row.trim();
          if (r.charAt(0) === '|') r = r.slice(1);
          if (r.charAt(r.length - 1) === '|') r = r.slice(0, -1);
          return r.split(/(?<!\\)\|/).map(function (c) { return c.trim().replace(/\\\|/g, '|'); });
        };
        var header = cells(line);
        var aligns = cells(lines[i + 1]).map(function (c) {
          var l = c.charAt(0) === ':';
          var r = c.charAt(c.length - 1) === ':';
          return l && r ? ' md-center' : r ? ' md-right' : '';
        });
        i += 2;
        var body = [];
        while (i < n && !/^\s*$/.test(lines[i]) && lines[i].indexOf('|') !== -1) {
          body.push(cells(lines[i]));
          i++;
        }
        var t = '<table><thead><tr>';
        for (var c1 = 0; c1 < header.length; c1++) {
          t += '<th class="' + (aligns[c1] || ' md-left').trim() + '">' + renderInline(header[c1]) + '</th>';
        }
        t += '</tr></thead><tbody>';
        for (var r1 = 0; r1 < body.length; r1++) {
          t += '<tr>';
          for (var c2 = 0; c2 < header.length; c2++) {
            t += '<td class="' + (aligns[c2] || ' md-left').trim() + '">' + renderInline(body[r1][c2] || '') + '</td>';
          }
          t += '</tr>';
        }
        t += '</tbody></table>';
        html.push(t);
        continue;
      }

      // citation
      if (/^\s{0,3}>/.test(line)) {
        flushPara();
        var quoted = [];
        while (i < n && /^\s{0,3}>/.test(lines[i])) {
          quoted.push(lines[i].replace(/^\s{0,3}>\s?/, ''));
          i++;
        }
        html.push('<blockquote>' + renderBlocks(quoted, depth + 1) + '</blockquote>');
        continue;
      }

      // liste
      if (LIST_ITEM.test(line)) {
        flushPara();
        var list = parseList(lines, i, depth);
        html.push(list.html);
        i = list.next;
        continue;
      }

      para.push(line);
      i++;
    }
    flushPara();
    return html.join('');
  }

  function renderItem(item, depth) {
    var lines = item.lines.slice();
    var head = lines.shift() || '';
    var prefix = '';
    var check = /^\[([ xX])\]\s+(.*)$/.exec(head);
    if (check) {
      prefix = '<span class="md-check">' + (check[1].toLowerCase() === 'x' ? '\u2611' : '\u2610') + '</span> ';
      head = check[2];
    }
    var html = '<li>' + prefix + renderInline(head);
    if (lines.length) {
      var rest = renderBlocks(lines, depth + 1);
      var lead = /^<p>([\s\S]*?)<\/p>/.exec(rest);
      if (lead) {
        html += '<br>' + lead[1];
        rest = rest.slice(lead[0].length);
      }
      html += rest;
    }
    return html + '</li>';
  }

  function parseList(lines, start, depth) {
    var first = LIST_ITEM.exec(lines[start]);
    var baseIndent = first[1].length;
    var ordered = /\d/.test(first[2].charAt(0));
    var items = [];
    var i = start;
    var n = lines.length;

    while (i < n) {
      var line = lines[i];
      if (/^\s*$/.test(line)) {
        var j = i + 1;
        while (j < n && /^\s*$/.test(lines[j])) j++;
        if (j < n) {
          var la = LIST_ITEM.exec(lines[j]);
          if (la && la[1].length === baseIndent && (/\d/.test(la[2].charAt(0)) === ordered)) {
            i = j; continue;
          }
          if (/^\s+/.test(lines[j]) && lines[j].match(/^\s*/)[0].length > baseIndent && items.length) {
            items[items.length - 1].lines.push('');
            i++;
            continue;
          }
        }
        break;
      }
      var lm = LIST_ITEM.exec(line);
      if (lm && lm[1].length === baseIndent && (/\d/.test(lm[2].charAt(0)) === ordered)) {
        items.push({ lines: [lm[3]] });
        i++;
        continue;
      }
      if (items.length) {
        var indent = line.match(/^\s*/)[0].length;
        if (indent > baseIndent || lm) {
          var strip = Math.min(indent, baseIndent + 2);
          items[items.length - 1].lines.push(line.slice(strip));
          i++;
          continue;
        }
      }
      break;
    }

    var inner = '';
    for (var k = 0; k < items.length; k++) inner += renderItem(items[k], depth);
    var tag = ordered ? 'ol' : 'ul';
    return { html: '<' + tag + '>' + inner + '</' + tag + '>', next: i };
  }

  function render(raw) {
    var text = String(raw == null ? '' : raw).replace(/\r\n?/g, '\n');
    return renderBlocks(text.split('\n'), 0);
  }

  global.VibeMarkdown = { render: render, renderInline: renderInline, escapeHtml: escapeHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = global.VibeMarkdown;
})(typeof window !== 'undefined' ? window : globalThis);
