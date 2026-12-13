use std::collections::{HashMap, HashSet};

use uuid::Uuid;
use zeroize::Zeroize;

use crate::models::{BacklinkRef, CalendarEvent, Note, SearchHit, SearchHitKind};

#[derive(Debug, Clone)]
struct IndexedDoc {
    id: Uuid,
    kind: SearchHitKind,
    title: String,
    title_lower: String,
    body: String,
    body_lower: String,
    tags: Vec<String>,
    wikilinks: Vec<String>,
    date_iso: Option<String>,
}

impl Zeroize for IndexedDoc {
    fn zeroize(&mut self) {
        self.title.zeroize();
        self.title_lower.zeroize();
        self.body.zeroize();
        self.body_lower.zeroize();
        for tag in &mut self.tags {
            tag.zeroize();
        }
        self.tags.clear();
        for wl in &mut self.wikilinks {
            wl.zeroize();
        }
        self.wikilinks.clear();
        if let Some(d) = &mut self.date_iso {
            d.zeroize();
        }
        self.date_iso = None;
    }
}

/// 100% In-RAM Full-Text Search & Backlink Graph Index.
///
/// Never writes any bytes to disk (no SQLite FTS5, no temp files).
/// Explicitly zeroizes every indexed string and token buffer on `purge()` and `Drop`.
#[derive(Default)]
pub struct RamSearchIndex {
    docs: HashMap<Uuid, IndexedDoc>,
    token_postings: HashMap<String, HashSet<Uuid>>,
    tag_postings: HashMap<String, HashSet<Uuid>>,
}

impl Drop for RamSearchIndex {
    fn drop(&mut self) {
        self.purge();
    }
}

impl RamSearchIndex {
    pub fn new() -> Self {
        Self::default()
    }

    /// Securely wipes all plaintext tokens, snippets, titles, and tags from RAM.
    pub fn purge(&mut self) {
        for (_, mut doc) in self.docs.drain() {
            doc.zeroize();
        }
        for (mut token, mut postings) in self.token_postings.drain() {
            token.zeroize();
            postings.clear();
        }
        for (mut tag, mut postings) in self.tag_postings.drain() {
            tag.zeroize();
            postings.clear();
        }
    }

    /// Number of currently indexed documents in RAM.
    pub fn len(&self) -> usize {
        self.docs.len()
    }

    pub fn is_empty(&self) -> bool {
        self.docs.is_empty()
    }

    /// Indexes or updates an unlocked Note in RAM.
    /// Trashed notes and double-locked notes should NOT be indexed unless explicitly unlocked.
    pub fn upsert_note(&mut self, note: &Note) {
        self.remove(&note.id);
        if note.is_trashed {
            return;
        }
        let extracted_links = if note.wikilinks.is_empty() {
            extract_wikilinks(&note.content_text)
        } else {
            note.wikilinks.clone()
        };
        let doc = IndexedDoc {
            id: note.id,
            kind: SearchHitKind::Note,
            title: note.title.clone(),
            title_lower: note.title.to_lowercase(),
            body: note.content_text.clone(),
            body_lower: note.content_text.to_lowercase(),
            tags: note.tags.clone(),
            wikilinks: extracted_links,
            date_iso: note.daily_date.clone(),
        };
        self.insert_doc(doc);
    }

    /// Indexes or updates a decrypted CalendarEvent in RAM.
    pub fn upsert_event(&mut self, event: &CalendarEvent) {
        self.remove(&event.id);
        let doc = IndexedDoc {
            id: event.id,
            kind: SearchHitKind::CalendarEvent,
            title: event.title.clone(),
            title_lower: event.title.to_lowercase(),
            body: event.description.clone(),
            body_lower: event.description.to_lowercase(),
            tags: event.tags.clone(),
            wikilinks: Vec::new(),
            date_iso: Some(event.date_iso.clone()),
        };
        self.insert_doc(doc);
    }

    /// Removes and zeroizes a single document from the RAM index.
    pub fn remove(&mut self, id: &Uuid) {
        if let Some(mut old) = self.docs.remove(id) {
            for token in tokenize(&old.title_lower)
                .into_iter()
                .chain(tokenize(&old.body_lower))
            {
                if let Some(set) = self.token_postings.get_mut(&token) {
                    set.remove(id);
                }
            }
            for tag in &old.tags {
                for prefix in expand_nested_tags(tag) {
                    if let Some(set) = self.tag_postings.get_mut(&prefix) {
                        set.remove(id);
                    }
                }
            }
            old.zeroize();
        }
    }

    fn insert_doc(&mut self, doc: IndexedDoc) {
        let id = doc.id;
        for token in tokenize(&doc.title_lower)
            .into_iter()
            .chain(tokenize(&doc.body_lower))
        {
            self.token_postings.entry(token).or_default().insert(id);
        }
        for tag in &doc.tags {
            for prefix in expand_nested_tags(tag) {
                self.tag_postings.entry(prefix).or_default().insert(id);
            }
        }
        self.docs.insert(id, doc);
    }

    /// Executes an instant full-text + `#nested/tag` search strictly in RAM.
    pub fn search(&self, query: &str, limit: usize) -> Vec<SearchHit> {
        let trimmed = query.trim();
        if trimmed.is_empty() {
            return Vec::new();
        }

        let mut required_tags: Vec<String> = Vec::new();
        let mut text_terms: Vec<String> = Vec::new();

        for part in trimmed.split_whitespace() {
            if let Some(tag) = part.strip_prefix('#') {
                let normalized = tag.trim().to_lowercase();
                if !normalized.is_empty() {
                    required_tags.push(normalized);
                }
            } else {
                let lower = part.to_lowercase();
                if !lower.is_empty() {
                    text_terms.push(lower);
                }
            }
        }

        // Candidate narrowing via tag postings if tags are present.
        let mut candidates: Option<HashSet<Uuid>> = None;
        for tag in &required_tags {
            let matching = self.tag_postings.get(tag).cloned().unwrap_or_default();
            candidates = Some(match candidates {
                Some(prev) => prev.intersection(&matching).copied().collect(),
                None => matching,
            });
        }

        let ids_to_score: Vec<Uuid> = match candidates {
            Some(set) => set.into_iter().collect(),
            None => self.docs.keys().copied().collect(),
        };

        let mut hits: Vec<SearchHit> = Vec::new();
        for id in ids_to_score {
            let Some(doc) = self.docs.get(&id) else {
                continue;
            };
            let mut score: u32 = if required_tags.is_empty() { 0 } else { 20 };
            let mut all_matched = true;

            for term in &text_terms {
                let mut term_score = 0u32;
                if doc.title_lower == *term {
                    term_score += 100;
                } else if doc.title_lower.contains(term.as_str()) {
                    term_score += 50;
                }
                if doc.body_lower.contains(term.as_str()) {
                    term_score += 20;
                }
                if doc.tags.iter().any(|t| t.to_lowercase().contains(term.as_str())) {
                    term_score += 30;
                }
                if term_score == 0 {
                    all_matched = false;
                    break;
                }
                score += term_score;
            }

            if all_matched && score > 0 {
                let snippet = build_snippet(&doc.body, text_terms.first().map(String::as_str));
                hits.push(SearchHit {
                    id: doc.id,
                    kind: doc.kind,
                    title: doc.title.clone(),
                    snippet,
                    tags: doc.tags.clone(),
                    score,
                    date_iso: doc.date_iso.clone(),
                });
            }
        }

        hits.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.title.cmp(&b.title)));
        hits.truncate(limit);
        hits
    }

    /// Resolves all incoming `[[WikiLink]]` backlinks pointing to `target_note_id` or `target_title`.
    pub fn backlinks_for(&self, target_note_id: &Uuid, target_title: &str) -> Vec<BacklinkRef> {
        let target_lower = target_title.trim().to_lowercase();
        let target_id_str = target_note_id.to_string().to_lowercase();
        let mut results = Vec::new();

        for doc in self.docs.values() {
            if doc.kind != SearchHitKind::Note || doc.id == *target_note_id {
                continue;
            }
            let links_match = doc.wikilinks.iter().any(|w| {
                let wl = w.trim().to_lowercase();
                (!target_lower.is_empty() && wl == target_lower) || wl == target_id_str
            });
            if links_match {
                results.push(BacklinkRef {
                    source_note_id: doc.id,
                    source_title: doc.title.clone(),
                    snippet: build_snippet(&doc.body, Some(&target_lower)),
                });
            }
        }

        results.sort_by(|a, b| a.source_title.cmp(&b.source_title));
        results
    }

    /// Lists all distinct tags (including nested hierarchy) sorted alphabetically with counts.
    pub fn all_tags_with_counts(&self) -> Vec<(String, usize)> {
        let mut counts: HashMap<String, usize> = HashMap::new();
        for doc in self.docs.values() {
            for tag in &doc.tags {
                *counts.entry(tag.clone()).or_insert(0) += 1;
            }
        }
        let mut list: Vec<(String, usize)> = counts.into_iter().collect();
        list.sort_by(|a, b| a.0.cmp(&b.0));
        list
    }
}

/// Extracts all `[[Target]]` or `[[Target|Alias]]` WikiLinks from note text.
pub fn extract_wikilinks(text: &str) -> Vec<String> {
    let mut links = Vec::new();
    let bytes = text.as_bytes();
    let mut i = 0;
    while i + 3 < bytes.len() {
        if bytes[i] == b'[' && bytes[i + 1] == b'[' {
            if let Some(rel_end) = text[i + 2..].find("]]") {
                let inner = &text[i + 2..i + 2 + rel_end];
                let target = inner.split('|').next().unwrap_or(inner).trim();
                if !target.is_empty() && !target.contains('\n') {
                    let t = target.to_string();
                    if !links.contains(&t) {
                        links.push(t);
                    }
                }
                i += 2 + rel_end + 2;
                continue;
            }
        }
        i += 1;
    }
    links
}

/// Expands nested tags like `finanzas/2026/impuestos` into
/// `["finanzas", "finanzas/2026", "finanzas/2026/impuestos"]`.
fn expand_nested_tags(tag: &str) -> Vec<String> {
    let clean = tag.trim().trim_start_matches('#').to_lowercase();
    let mut out = Vec::new();
    let mut acc = String::new();
    for (idx, part) in clean.split('/').enumerate() {
        if part.is_empty() {
            continue;
        }
        if idx > 0 {
            acc.push('/');
        }
        acc.push_str(part);
        out.push(acc.clone());
    }
    out
}

fn tokenize(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric() && c != '_' && c != '-')
        .filter(|t| t.len() >= 2)
        .map(ToString::to_string)
        .collect()
}

fn build_snippet(body: &str, needle_lower: Option<&str>) -> String {
    let trimmed = body.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if let Some(needle) = needle_lower {
        if !needle.is_empty() {
            let lower = trimmed.to_lowercase();
            if let Some(byte_pos) = lower.find(needle) {
                // Find safe UTF-8 char boundaries around match.
                let start = floor_char_boundary(trimmed, byte_pos.saturating_sub(48));
                let end = ceil_char_boundary(trimmed, (byte_pos + needle.len() + 96).min(trimmed.len()));
                let mut snip = String::new();
                if start > 0 {
                    snip.push_str("...");
                }
                snip.push_str(trimmed[start..end].trim());
                if end < trimmed.len() {
                    snip.push_str("...");
                }
                return snip;
            }
        }
    }
    let end = ceil_char_boundary(trimmed, 140.min(trimmed.len()));
    let mut snip = trimmed[..end].to_string();
    if end < trimmed.len() {
        snip.push_str("...");
    }
    snip
}

fn floor_char_boundary(s: &str, mut idx: usize) -> usize {
    idx = idx.min(s.len());
    while idx > 0 && !s.is_char_boundary(idx) {
        idx -= 1;
    }
    idx
}

fn ceil_char_boundary(s: &str, mut idx: usize) -> usize {
    idx = idx.min(s.len());
    while idx < s.len() && !s.is_char_boundary(idx) {
        idx += 1;
    }
    idx
}
