// One-time tickets for running a task's page inside a sandboxed iframe. The frame cannot send headers,
// so it must not receive the API token either: a ticket opens exactly one page, once.
import { randomUUID } from "node:crypto";

interface Ticket {
	path: string;
	expires: number;
}

const TTL_MS = 60_000;
const tickets = new Map<string, Ticket>();

/** Issue a ticket for one file; it is consumed on first use and expires quickly. */
export function issueAppTicket(path: string): string {
	const now = Date.now();
	for (const [key, ticket] of tickets) if (ticket.expires <= now) tickets.delete(key);
	const ticket = randomUUID();
	tickets.set(ticket, { path, expires: now + TTL_MS });
	return ticket;
}

/** Read the file behind a ticket, once. Returns undefined for unknown or expired tickets. */
export function consumeAppTicket(ticket: string): string | undefined {
	const found = tickets.get(ticket);
	if (!found) return undefined;
	tickets.delete(ticket);
	return found.expires > Date.now() ? found.path : undefined;
}