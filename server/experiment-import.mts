// The read-only import preview: what would be brought from an old conversation into a fresh
// experiment, cut at a chosen message. It separates the three kinds of content the user must be able
// to tell apart before importing: what was actually recorded at that point (recorded), what the user
// separately chose to add (supplements), and what the record expects but does not contain (missing).
// It never imports what comes after the cut, and it filters out the four categories that must not
// cross into an experiment: subsequent messages, private inspirations, permission authorizations, and
// credentials. In-progress tasks are listed as excluded, not imported. This is a preview only; it
// reads and reports, it changes nothing.

/** One message in the old conversation, with the metadata the preview needs. */
export interface ImportMessage {
	id: string;
	role: "user" | "assistant" | "tool";
	/** The content category; permission grants and credentials are filtered out of the import. */
	kind?: "chat" | "permission" | "credential";
	/** File paths this message delivered, so a missing capture can be reported. */
	deliveredFiles?: string[];
}

/** A task board row, so the preview can tell a finished task from one still running. */
export interface ImportTaskRow {
	id: string;
	status: "done" | "active" | "pending" | "blocked";
}

export interface ImportTaskBoard {
	revision: string;
	tasks: ImportTaskRow[];
}

/** A file version that was captured (content-addressed), so a restore can verify it. */
export interface ImportFileVersion {
	path: string;
	sha256: string;
}

/** What the user separately chose to add on top of the recorded scene. */
export interface ImportSupplement {
	kind: "file" | "context" | "note";
	label: string;
}

export interface ImportPreviewInputs {
	/** The old conversation's messages in order. */
	messages: ImportMessage[];
	/** The id of the message that marks the cut; everything after it is subsequent. */
	referenceId: string;
	/** The task board as recorded at the cut, when one exists. */
	taskBoard?: ImportTaskBoard;
	/** File versions that were captured, keyed by path. */
	fileVersions: ImportFileVersion[];
	/** What the user chose to supplement. */
	supplements: ImportSupplement[];
	/** Private inspirations, which never enter an experiment; listed only to show they are excluded. */
	privateInspirations: string[];
}

export interface ImportPreview {
	referenceId: string;
	recorded: {
		messages: ImportMessage[];
		taskBoard: ImportTaskBoard | undefined;
		fileVersions: ImportFileVersion[];
	};
	supplements: ImportSupplement[];
	missing: {
		/** Files a recorded message delivered but no captured version exists for. */
		unrecordedFiles: string[];
		/** True when no task board was recorded at the cut. */
		noTaskBoard: boolean;
	};
	excluded: {
		subsequent: ImportMessage[];
		privateInspirations: string[];
		authorizations: ImportMessage[];
		credentials: ImportMessage[];
		inProgressTasks: ImportTaskRow[];
	};
}

/**
 * Build the read-only import preview. The cut is the reference message: everything up to and including
 * it is the recorded scene (minus permission grants and credentials), everything after is subsequent
 * and excluded. Delivered files without a captured version are missing; a running task is excluded, not
 * imported. Private inspirations are always excluded.
 */
export function buildImportPreview(inputs: ImportPreviewInputs): ImportPreview {
	const cutIndex = inputs.messages.findIndex((m) => m.id === inputs.referenceId);
	// A missing reference means the cut is unknown; treat the whole record as subsequent (import nothing).
	const recordedMessages = cutIndex < 0 ? [] : inputs.messages.slice(0, cutIndex + 1);
	const subsequent = cutIndex < 0 ? inputs.messages : inputs.messages.slice(cutIndex + 1);

	const authorizations = recordedMessages.filter((m) => m.kind === "permission");
	const credentials = recordedMessages.filter((m) => m.kind === "credential");
	const recordedChat = recordedMessages.filter((m) => m.kind !== "permission" && m.kind !== "credential");

	const capturedPaths = new Set(inputs.fileVersions.map((f) => f.path));
	const unrecordedFiles: string[] = [];
	for (const m of recordedChat) {
		for (const file of m.deliveredFiles ?? []) {
			if (!capturedPaths.has(file) && !unrecordedFiles.includes(file)) unrecordedFiles.push(file);
		}
	}
	unrecordedFiles.sort();

	const inProgressTasks = (inputs.taskBoard?.tasks ?? []).filter((t) => t.status === "active");

	return {
		referenceId: inputs.referenceId,
		recorded: {
			messages: recordedChat,
			taskBoard: inputs.taskBoard,
			fileVersions: [...inputs.fileVersions],
		},
		supplements: [...inputs.supplements],
		missing: {
			unrecordedFiles,
			noTaskBoard: !inputs.taskBoard,
		},
		excluded: {
			subsequent,
			privateInspirations: [...inputs.privateInspirations],
			authorizations,
			credentials,
			inProgressTasks,
		},
	};
}
