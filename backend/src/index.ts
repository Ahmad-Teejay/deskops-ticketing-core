import { createServer } from 'node:http';
import jwt = require('jsonwebtoken');
import { Server } from 'socket.io';
import { prisma } from './db';
import { attachSocketServer, ticketRoom } from './realtime';

import app from './app';

type SocketAuth = {
  userId: string;
  organisationId: string;
  role: string;
};

type SocketDataWithAuth = {
  auth?: SocketAuth;
};

const PORT = process.env.PORT || 8080;
const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: process.env.FRONTEND_ORIGIN || 'http://localhost:5173'
  },
});

attachSocketServer(io);

io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  const secret = process.env.JWT_SECRET;

  if (typeof token !== 'string' || !secret) {
    next(new Error('Authentication required'));
    return;
  }

  try {
    const payload = jwt.verify(token, secret, {
      algorithms: ['HS256'],
    });

    if (
      typeof payload === 'string' ||
      typeof payload.sub !== 'string' ||
      typeof payload.organisationId !== 'string' ||
      typeof payload.role !== 'string'
    ) {
      next(new Error('Invalid token'));
      return;
    }

    const socketData = socket.data as SocketDataWithAuth;
    socketData.auth = {
      userId: payload.sub,
      organisationId: payload.organisationId,
      role: payload.role,
    };

    next();
  } catch {
    next(new Error('Invalid or expired token'));
  }
});

io.on('connection', (socket) => {
  const socketData = socket.data as SocketDataWithAuth;
  const auth = socketData.auth;

  if (!auth) {
    socket.disconnect(true);
    return;
  }

  socket.on('ticket:watch', async (ticketId: unknown) => {
    if (typeof ticketId !== 'string') {
      socket.emit('ticket:error', { error: 'NOT_FOUND' });
      return;
    }

    try {
      const ticket = await prisma.ticket.findFirst({
        where: {
          id: ticketId,
          organisationId: auth.organisationId,
          ...(auth.role === 'RESIDENT'
            ? { residentId: auth.userId }
            : {}),
        },
        select: { id: true },
      });

      if (!ticket) {
        socket.emit('ticket:error', { error: 'NOT_FOUND' });
        return;
      }

      socket.join(ticketRoom(auth.organisationId, ticket.id));
    } catch {
      socket.emit('ticket:error', { error: 'SERVER_ERROR' });
    }
  });
});

httpServer.listen(PORT,  () => {
  console.log(`Server running on port ${PORT}`);
});