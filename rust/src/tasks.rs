//! Pure decision logic. Native task objects, identifiers and permissions stay in DSH.
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize)]
pub struct Task {
    id: String,
    workspace: String,
    purpose: String,
    runnable: bool,
    automatic: bool,
    dependencies: Vec<String>,
    workspaces: Vec<String>,
}

#[derive(Deserialize)]
pub struct Plan {
    tasks: Vec<Task>, // sorted with the Host's v1 tie-breaker
    files: Vec<String>,
    goal: String,
}

#[derive(Serialize, Debug)]
pub struct Selected {
    workspaces: BTreeSet<String>,
    order: Vec<usize>,
    cycle: bool,
    manual: bool,
}

fn requested(goal: &str, purpose: &str) -> bool {
    match purpose {
        "test" | "lint" | "typecheck" => matches!(goal, "verify" | "all"),
        "build" => matches!(goal, "build" | "all"),
        _ => false,
    }
}

pub fn plan(input: Plan) -> Option<Selected> {
    let tasks = input.tasks;
    let by_id: BTreeMap<_, _> = tasks.iter().enumerate().map(|(i, t)| (&t.id, i)).collect();
    if by_id.len() != tasks.len() {
        return None;
    }

    // Workspace impact and task execution dependencies are different graphs.
    let mut all = BTreeSet::new();
    let mut dependents: BTreeMap<&str, Vec<&str>> = BTreeMap::new();
    let mut edges = Vec::with_capacity(tasks.len());
    for task in &tasks {
        let deps: Vec<_> = task
            .dependencies
            .iter()
            .filter_map(|id| by_id.get(id).copied())
            .collect();
        if task.workspace != "." {
            all.insert(task.workspace.as_str());
        }
        for ws in &task.workspaces {
            if ws != "." {
                all.insert(ws.as_str());
            }
        }
        if task.workspace != "." {
            for ws in task
                .workspaces
                .iter()
                .chain(deps.iter().map(|&idx| &tasks[idx].workspace))
            {
                if ws != "." {
                    dependents.entry(ws).or_default().push(&task.workspace);
                }
            }
        }
        edges.push(deps);
    }
    let mut affected = BTreeSet::new();
    'files: for file in &input.files {
        // Walk upward to the innermost package; prefix-only sibling matches are invalid.
        let mut path = file.as_str();
        loop {
            if let Some(ws) = all.get(path) {
                affected.insert(*ws);
                break;
            }
            let Some((parent, _)) = path.rsplit_once('/') else {
                affected = all;
                break 'files;
            };
            path = parent;
        }
    }
    let mut pending: Vec<_> = affected.iter().copied().collect();
    while let Some(ws) = pending.pop() {
        for &dependent in dependents.get(ws).into_iter().flatten() {
            if affected.insert(dependent) {
                pending.push(dependent);
            }
        }
    }

    let mut selected = BTreeSet::new();
    let mut pending: Vec<_> = tasks
        .iter()
        .enumerate()
        .filter_map(|(i, t)| {
            (requested(&input.goal, &t.purpose)
                && (t.workspace == "." || affected.contains(t.workspace.as_str())))
            .then_some(i)
        })
        .collect();
    let mut manual = false;
    while let Some(i) = pending.pop() {
        if !tasks[i].runnable || !tasks[i].automatic || !selected.insert(i) {
            continue;
        }
        for &dep in &edges[i] {
            if !tasks[dep].automatic {
                manual = true;
            }
            pending.push(dep);
        }
    }

    let mut children = vec![Vec::new(); tasks.len()];
    let mut degree = vec![0usize; tasks.len()];
    let mut ready = BTreeSet::new();
    for &i in &selected {
        for &dep in &edges[i] {
            if selected.contains(&dep) {
                degree[i] += 1;
                children[dep].push(i);
            }
        }
        if degree[i] == 0 {
            ready.insert(i);
        }
    }
    let mut order = Vec::with_capacity(selected.len());
    while let Some(i) = ready.pop_first() {
        order.push(i);
        for &dep in &children[i] {
            degree[dep] -= 1;
            if degree[dep] == 0 {
                ready.insert(dep);
            }
        }
    }
    let cycle = order.len() != selected.len();
    if cycle {
        order.extend(selected.into_iter().filter(|&i| degree[i] != 0));
    }
    Some(Selected {
        workspaces: affected.into_iter().map(String::from).collect(),
        order,
        cycle,
        manual,
    })
}

#[derive(Deserialize)]
pub struct Identity {
    source: String,
    workspace: String,
    purpose: String,
    #[serde(rename = "manifestDigest")]
    digest: String,
}

#[derive(Deserialize)]
pub struct Evidence {
    #[serde(flatten)]
    task: Identity,
    outcome: String,
    success: bool,
}

#[derive(Deserialize)]
pub struct Review {
    incomplete: bool,
    mismatch: bool,
    rows: Vec<(String, Option<Identity>, Option<Evidence>)>,
}

#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Verdict {
    verdict: &'static str,
    missing_task_ids: Vec<usize>,
    running_task_ids: Vec<usize>,
    failed_task_ids: Vec<usize>,
    stale_task_ids: Vec<usize>,
    reason_codes: Vec<&'static str>,
}

pub fn verify(input: Review) -> Verdict {
    let mut v = Verdict::default();
    let (mut changed, mut manifest, mut wrong_task) = (false, false, false);
    for (i, (digest, task, receipt)) in input.rows.iter().enumerate() {
        let Some(task) = task else {
            changed = true;
            v.stale_task_ids.push(i);
            continue;
        };
        if *digest != task.digest
            || receipt
                .as_ref()
                .is_some_and(|r| r.task.digest != task.digest)
        {
            manifest = true;
            v.stale_task_ids.push(i);
            continue;
        }
        let Some(r) = receipt else {
            v.missing_task_ids.push(i);
            continue;
        };
        if r.task.source != task.source
            || r.task.workspace != task.workspace
            || r.task.purpose != task.purpose
        {
            wrong_task = true;
            v.stale_task_ids.push(i);
        } else if r.outcome == "running" {
            v.running_task_ids.push(i);
        } else if r.outcome != "succeeded" || !r.success {
            v.failed_task_ids.push(i);
        }
    }
    let reasons = [
        (input.incomplete, "discovery-incomplete"),
        (input.rows.is_empty(), "no-required-tasks"),
        (input.mismatch, "plan-digest-mismatch"),
        (changed, "task-set-changed"),
        (manifest, "manifest-changed"),
        (wrong_task, "receipt-task-mismatch"),
        (!v.missing_task_ids.is_empty(), "missing-receipt"),
        (!v.running_task_ids.is_empty(), "running-receipt"),
        (!v.failed_task_ids.is_empty(), "unsuccessful-receipt"),
    ];
    v.reason_codes = reasons
        .into_iter()
        .filter_map(|(active, code)| active.then_some(code))
        .collect();
    v.verdict = if input.mismatch || !v.stale_task_ids.is_empty() {
        "stale"
    } else if input.incomplete || !v.failed_task_ids.is_empty() {
        "failed"
    } else if !v.reason_codes.is_empty() {
        "pending"
    } else {
        "passed"
    };
    v
}

// A check may reference a 1-based number or exact text. Never infer coverage by position.
type Checks = (Vec<String>, Vec<(Option<usize>, Option<String>)>);
pub fn coverage((criteria, checks): Checks) -> Option<Vec<usize>> {
    if criteria.len() != checks.len() {
        return None;
    }
    let mut matched = BTreeSet::new();
    let mut result = Vec::new();
    for (index, text) in checks {
        let i = match index {
            Some(n) => n.checked_sub(1)?,
            None => criteria
                .iter()
                .position(|value| Some(value) == text.as_ref())?,
        };
        let exact = criteria.get(i)?;
        if text.is_some_and(|v| v != *exact) || !matched.insert(i) {
            return None;
        }
        result.push(i);
    }
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn task(id: &str, workspace: &str, deps: &[&str]) -> Task {
        Task {
            id: id.into(),
            workspace: workspace.into(),
            purpose: "test".into(),
            runnable: true,
            automatic: true,
            dependencies: deps.iter().map(|s| s.to_string()).collect(),
            workspaces: vec![],
        }
    }

    #[test]
    fn reverse_dependencies_and_manual_cycles() {
        let mut manual = task("manual", "other", &[]);
        manual.automatic = false;
        let rows = vec![
            task("a", "apps/a", &["b"]),
            task("b", "apps/b", &["a", "manual"]),
            manual,
            task("root", ".", &[]),
        ];
        let selected = plan(Plan {
            tasks: rows,
            files: vec!["apps/a/src/计划.rs".into()],
            goal: "verify".into(),
        })
        .unwrap();
        assert_eq!(selected.order, [3, 0, 1]);
        assert!(selected.cycle && selected.manual);
        assert_eq!(selected.workspaces.len(), 2);
    }

    #[test]
    fn stale_beats_failed_and_missing() {
        let review = verify(Review {
            incomplete: true,
            mismatch: false,
            rows: vec![("a".into(), None, None)],
        });
        assert_eq!(review.verdict, "stale");
        assert_eq!(
            review.reason_codes,
            ["discovery-incomplete", "task-set-changed"]
        );
        assert_eq!(
            verify(Review {
                incomplete: false,
                mismatch: false,
                rows: vec![]
            })
            .verdict,
            "pending"
        );
    }

    #[test]
    fn reports_must_cover_each_criterion_once() {
        let criteria = vec!["A".into(), "B".into()];
        assert_eq!(
            coverage((
                criteria.clone(),
                vec![(Some(2), None), (None, Some("A".into()))]
            )),
            Some(vec![1, 0])
        );
        assert!(coverage((criteria.clone(), vec![(Some(1), None), (Some(1), None)])).is_none());
        assert!(coverage((criteria, vec![(Some(1), Some("B".into())), (Some(2), None)])).is_none());
    }
}
