import type { Server } from 'socket.io';

let socketServer: Server | undefined;

export function attachSocketServer(server: Server): void {
  socketServer = server;
}

export function ticketRoom(organisationId: string, ticketId: string): string {
  return `organisation:${organisationId}:ticket:${ticketId}`;
}

export function notifyTicketChanged(
  organisationId: string,
  ticketId: string,
): void {
  socketServer
    ?.to(ticketRoom(organisationId, ticketId))
    .emit('ticket:changed', { ticketId });
}