//! Operations over metadata. Returned indices always refer to caller-owned values.
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet, HashSet};

#[derive(Deserialize)]
struct Row<'a>(#[serde(borrow)] Cow<'a, str>, #[serde(borrow)] Cow<'a, str>);

#[derive(Deserialize)]
pub struct Directory<'a> {
    path: String,
    outputs: Vec<String>,
    #[serde(borrow)]
    rows: Vec<Row<'a>>,
}

// Keep the Host's locale order. An error belongs to its position in the walk:
// the reader may cancel or fail while traversing an earlier subtree.
pub fn directory(input: Directory<'_>) -> String {
    // Borrow unescaped names from the input. Keep the original walk order even
    // when the host collator considers different spellings equivalent.
    let mut seen = HashSet::with_capacity(input.rows.len());
    let outputs: Vec<_> = input
        .outputs
        .iter()
        .filter_map(|path| {
            if input.path == "." {
                Some(path.as_str())
            } else {
                path.strip_prefix(input.path.as_str())?.strip_prefix('/')
            }
        })
        .collect();
    let mut actions = String::with_capacity(input.rows.len());
    for Row(name, kind) in &input.rows {
        let name = name.as_ref();
        let action = if name.is_empty()
            || name == "."
            || name == ".."
            || name.contains(['/', '\\', '\0'])
            || !seen.insert(name)
        {
            'i'
        } else if name == ".git" || name == "node_modules" {
            '-'
        } else if outputs.contains(&name) {
            if kind == "directory" { '-' } else { 'o' }
        } else {
            match kind.as_ref() {
                "file" => 'f',
                "directory" => 'd',
                _ => 'x',
            }
        };
        actions.push(action);
    }
    actions
}

fn task_document(path: &str) -> bool {
    let mut parts = path.rsplit(['/', '\\']);
    if !matches!(parts.next(), Some("PLAN.md" | "READY.md")) {
        return false;
    }
    let Some(id) = parts.next() else { return false };
    if parts.next() != Some("tasks") || parts.next() != Some("docs") {
        return false;
    }
    let bytes = id.as_bytes();
    if !(29..=76).contains(&bytes.len()) {
        return false;
    }
    let split = bytes.len() - 17;
    bytes[..11].iter().enumerate().all(|(i, b)| {
        if matches!(i, 4 | 7 | 10) {
            *b == b'-'
        } else {
            b.is_ascii_digit()
        }
    }) && bytes[11..split]
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
        && bytes[split] == b'-'
        && bytes[split + 1..]
            .iter()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(b))
}

#[derive(Deserialize)]
pub struct Deliveries {
    pub previous: Vec<String>,         // newest first
    pub incoming: Vec<(String, bool)>, // chronological, true if overwriting description
    pub limit: usize,
}

#[derive(Serialize)]
pub struct Index {
    pub rows: Vec<(usize, usize)>, // last update, last description
    pub truncated: bool,
}

// Evict immediately: a path that returns after eviction cannot inherit an old description.
pub fn deliveries(input: Deliveries) -> Index {
    let mut by_path = BTreeMap::new();
    let mut order = BTreeMap::new();
    let mut truncated = false;
    let offset = input.previous.len();
    for (i, path) in input.previous.iter().enumerate().rev() {
        let key = offset - i - 1;
        by_path.insert(path, key);
        order.insert(key, (path, i, i));
    }
    for (i, (path, describe)) in input.incoming.iter().enumerate() {
        if task_document(path) {
            continue;
        }
        let key = offset + i;
        let old = by_path.insert(path, key).and_then(|k| order.remove(&k));
        let description = old.filter(|_| !describe).map_or(key, |row| row.2);
        order.insert(key, (path, key, description));
        if order.len() > input.limit {
            if let Some((_, (evicted, _, _))) = order.pop_first() {
                by_path.remove(evicted);
            }
            truncated = true;
        }
    }
    Index {
        rows: order.into_values().rev().map(|(_, i, d)| (i, d)).collect(),
        truncated,
    }
}

/// Deduplicate local paths or canonical web URLs without copying titles or file contents.
pub fn unique((keys, limit): (Vec<String>, usize)) -> (Vec<usize>, usize) {
    let mut seen = BTreeSet::new();
    let mut keep = Vec::new();
    for (i, key) in keys.iter().enumerate() {
        if seen.insert(key) && keep.len() < limit {
            keep.push(i);
        }
    }
    (keep, seen.len())
}

/// Regular file names eligible for final delivery. Host containment and fresh
/// lstat checks are still required after selection.
pub fn final_names(names: Vec<String>) -> Vec<usize> {
    names
        .iter()
        .enumerate()
        .filter_map(|(i, name)| {
            let ext = name.rsplit_once('.').map_or("", |(_, ext)| ext);
            let ignored = name.is_empty()
                || name.starts_with('.')
                || name.ends_with('~')
                || name.contains(['/', '\\'])
                || name.chars().any(|c| c < ' ')
                || ext.eq_ignore_ascii_case("part")
                || ext.eq_ignore_ascii_case("tmp");
            (!ignored).then_some(i)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn skip_incomplete_files() {
        let rows = [
            "预算.xlsx",
            ".draft",
            "draft.TMP",
            "report.PaRT",
            "file~",
            "文档.docx",
            "a/b",
            r"..\b",
            "a\n",
        ]
        .map(String::from);
        assert_eq!(final_names(rows.into()), [0, 5]);
    }
    #[test]
    fn excludes_only_owned_documents() {
        let id = "2026-12-12-a-0123456789abcdef";
        assert!(task_document(&format!(r"C:\采购\docs\tasks\{id}\READY.md")));
        assert!(task_document(&format!("/docs/tasks/{id}/PLAN.md")));
        assert!(!task_document(&format!("/docs/tasks/{id}/PLAN.docx")));
        assert!(!task_document(
            "/docs/tasks/二〇二六年十二月-0123456789abcdef/PLAN.md"
        ));
        assert!(!task_document(
            "/docs/tasks/2026-12-12--0123456789abcdef/PLAN.md"
        ));
    }
    #[test]
    fn updates_keep_descriptions_only_while_present() {
        let index = deliveries(Deliveries {
            previous: vec!["a".into(), "b".into()],
            limit: 2,
            incoming: vec![("a".into(), false), ("c".into(), true), ("b".into(), false)],
        });
        assert!(index.truncated);
        assert_eq!(index.rows, [(4, 4), (3, 3)]);
    }
    #[test]
    fn borrows_plain_names_and_matches_only_direct_outputs() {
        let dir: Directory<'_> = serde_json::from_str(
            r#"{"path":"src","outputs":["src/out","build","srcx/test"],"rows":[["货品","file"],["a\"b","file"],["out","directory"],["build","file"],["货品","file"],["test","file"]]}"#,
        ).unwrap();
        assert!(matches!(&dir.rows[0].0, Cow::Borrowed(_)));
        assert!(matches!(&dir.rows[1].0, Cow::Owned(_)));
        assert_eq!(directory(dir), "ff-fif");
    }
    #[test]
    fn validates_each_directory_before_reading() {
        let dir = Directory {
            path: ".".into(),
            outputs: vec!["build".into()],
            rows: vec![
                ("a", "file"),
                ("a", "file"),
                ("build", "file"),
                (".git", "directory"),
                ("..", "file"),
                (r"a\b", "file"),
                ("src", "directory"),
                ("link", "unsupported"),
            ]
            .into_iter()
            .map(|(a, b)| Row(a.into(), b.into()))
            .collect(),
        };
        assert_eq!(directory(dir), "fio-iidx");
        assert_eq!(
            unique((vec!["a".into(), "a".into(), "b".into()], 1)),
            (vec![0], 2)
        );
    }
}
