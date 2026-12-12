// Parent -> child hierarchy for tasks & milestones. Every projecttask carries a
// `parent` ref (see ProjectTask), so a flat list is really a forest. These helpers
// build the tree, flatten it back to visible rows honoring expand/collapse state,
// and share the indent + chevron affordance across all three list surfaces.
import { useEffect, useRef, useState, useCallback } from "react";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui-kit";
import type { ProjectTask } from "@/lib/data-api";

export interface TaskTreeNode {
	item: ProjectTask;
	depth: number;
	children: TaskTreeNode[];
}

/**
 * Turn a flat list into a forest keyed on `parent.id`. A row whose parent isn't in
 * the list (top-level, filtered out, or a cross-list parent like a milestone) becomes
 * a root. Sibling order follows input order. Cycle-safe: any node unreachable from a
 * root (a malformed parent loop) is rescued as a root so nothing ever disappears.
 */
export function buildTaskTree(rows: ProjectTask[]): TaskTreeNode[] {
	const nodeById = new Map<string, TaskTreeNode>();
	rows.forEach((item) => nodeById.set(item.id, { item, depth: 0, children: [] }));

	// Resolve each row's parent, but never attach a node under a descendant of itself —
	// walking the ancestor chain and hitting the node again means the data has a parent
	// cycle, so we surface that node as a root instead. This keeps `children` acyclic, so
	// the depth pass and every downstream walk (flattenVisible/collectAllIds) terminate.
	const roots: TaskTreeNode[] = [];
	rows.forEach((item) => {
		const node = nodeById.get(item.id)!;
		const parentId = item.parent?.id;
		let cyclic = false;
		const seenAncestors = new Set<string>([item.id]);
		let cursor: string | undefined = parentId;
		while (cursor) {
			if (seenAncestors.has(cursor)) {
				cyclic = true;
				break;
			}
			seenAncestors.add(cursor);
			cursor = nodeById.get(cursor)?.item.parent?.id;
		}
		const parentNode = !cyclic && parentId ? nodeById.get(parentId) : undefined;
		if (parentNode && parentNode !== node) parentNode.children.push(node);
		else roots.push(node);
	});

	// Tree is acyclic now, so a plain DFS assigns depth safely.
	const assign = (node: TaskTreeNode, depth: number) => {
		node.depth = depth;
		node.children.forEach((c) => assign(c, depth + 1));
	};
	roots.forEach((r) => assign(r, 0));

	return roots;
}

export interface FlatTaskRow {
	item: ProjectTask;
	depth: number;
	hasChildren: boolean;
}

/** Depth-first walk that only descends into expanded parents. */
export function flattenVisible(nodes: TaskTreeNode[], expanded: Set<string>): FlatTaskRow[] {
	const out: FlatTaskRow[] = [];
	const walk = (list: TaskTreeNode[]) => {
		list.forEach((node) => {
			const hasChildren = node.children.length > 0;
			out.push({ item: node.item, depth: node.depth, hasChildren });
			if (hasChildren && expanded.has(node.item.id)) walk(node.children);
		});
	};
	walk(nodes);
	return out;
}

export function collectAllIds(nodes: TaskTreeNode[]): string[] {
	const ids: string[] = [];
	const walk = (list: TaskTreeNode[]) =>
		list.forEach((n) => {
			ids.push(n.item.id);
			walk(n.children);
		});
	walk(nodes);
	return ids;
}

/**
 * Expand/collapse state for a tree. Every newly-seen node defaults to expanded (so the
 * whole hierarchy is visible on load) while preserving any collapses the user has made.
 * Pass a memoized `nodes` (build via useMemo) so the effect only runs when data changes.
 */
export function useTreeExpansion(nodes: TaskTreeNode[]) {
	const [expanded, setExpanded] = useState<Set<string>>(new Set());
	const seenRef = useRef<Set<string>>(new Set());

	useEffect(() => {
		const ids = collectAllIds(nodes);
		setExpanded((prev) => {
			let changed = false;
			const next = new Set(prev);
			for (const id of ids) {
				if (!seenRef.current.has(id)) {
					seenRef.current.add(id);
					next.add(id);
					changed = true;
				}
			}
			return changed ? next : prev;
		});
	}, [nodes]);

	const toggle = useCallback((id: string) => {
		setExpanded((prev) => {
			const next = new Set(prev);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}, []);

	return { expanded, toggle };
}

/**
 * Wraps a table's name-cell content with tree indentation and, for parents, a chevron
 * toggle. Leaf rows get a same-width spacer so every name aligns to the same column.
 */
export function TreeToggle({
	depth,
	hasChildren,
	open,
	onToggle,
	children,
}: {
	depth: number;
	hasChildren: boolean;
	open: boolean;
	onToggle: () => void;
	children: ReactNode;
}) {
	return (
		<div className="flex items-center" style={{ paddingLeft: depth * 18 }}>
			{hasChildren ? (
				<button
					className="icon-btn"
					style={{ width: 20, height: 20, marginRight: 2, flexShrink: 0 }}
					onClick={onToggle}
					aria-label={open ? "Collapse" : "Expand"}
				>
					<Icon name={open ? "chevDown" : "chevRight"} size={13} />
				</button>
			) : (
				<span style={{ display: "inline-block", width: 22, flexShrink: 0 }} />
			)}
			{children}
		</div>
	);
}
