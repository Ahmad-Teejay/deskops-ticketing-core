import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import './App.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8080';

type User = {
  userId: string;
  organisationId: string;
  role: string;
};

type Ticket = {
  id: string;
  title: string;
  description: string;
  status: string;
  isBlocking: boolean;
};

type Comment = {
  id: string;
  authorId: string;
  visibility: 'PUBLIC' | 'INTERNAL';
  body: string;
  createdAt: string;
};

async function api<T>(
  path: string,
  token?: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message ?? data.error ?? `Request failed (${response.status})`);
  }

  return data as T;
}

async function loadTicketData(token: string, ticketId: string) {
  const encodedId = encodeURIComponent(ticketId);

  return Promise.all([
    api<Ticket>(`/api/v1/tickets/${encodedId}`, token),
    api<Comment[]>(`/api/v1/tickets/${encodedId}/comments`, token),
  ]);
}

function App() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [user, setUser] = useState<User | null>(null);

  const [ticketIdInput, setTicketIdInput] = useState('');
  const [activeTicketId, setActiveTicketId] = useState('');
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);

  const [visibility, setVisibility] = useState<'PUBLIC' | 'INTERNAL'>('PUBLIC');
  const [commentBody, setCommentBody] = useState('');
  const [message, setMessage] = useState('');
  const [isLive, setIsLive] = useState(false);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');

    try {
      const login = await api<{ token: string }>('/api/v1/auth/login', undefined, {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      const currentUser = await api<User>('/api/v1/me', login.token);

      setToken(login.token);
      setUser(currentUser);
      setMessage('Signed in.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not sign in.');
    }
  }

  async function handleLoadTicket(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');

    const id = ticketIdInput.trim();

    if (!id) {
      setMessage('Enter a ticket ID.');
      return;
    }

    try {
      const [ticketData, commentData] = await loadTicketData(token, id);
      setTicket(ticketData);
      setComments(commentData);
      setActiveTicketId(id);
      setMessage('Ticket loaded. Live updates are connecting.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load ticket.');
    }
  }

  async function handleAddComment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');

    try {
      await api(`/api/v1/tickets/${encodeURIComponent(activeTicketId)}/comments`, token, {
        method: 'POST',
        body: JSON.stringify({ visibility, body: commentBody }),
      });

      const [ticketData, commentData] = await loadTicketData(token, activeTicketId);
      setTicket(ticketData);
      setComments(commentData);
      setCommentBody('');
      setMessage('Comment added.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not add comment.');
    }
  }

  function handleLogout() {
    setToken('');
    setUser(null);
    setTicket(null);
    setComments([]);
    setActiveTicketId('');
    setIsLive(false);
    setMessage('Signed out.');
  }

  useEffect(() => {
    if (!token || !activeTicketId) return;

    const socket = io(API_URL, { auth: { token } });

    socket.on('connect', () => {
      setIsLive(true);
      socket.emit('ticket:watch', activeTicketId);
    });

    socket.on('disconnect', () => setIsLive(false));

    socket.on('ticket:changed', (event: { ticketId: string }) => {
      if (event.ticketId !== activeTicketId) return;

      loadTicketData(token, activeTicketId)
        .then(([ticketData, commentData]) => {
          setTicket(ticketData);
          setComments(commentData);
        })
        .catch((error: unknown) => {
          setMessage(error instanceof Error ? error.message : 'Could not refresh ticket.');
        });
    });

    socket.on('ticket:error', () => {
      setMessage('You are not allowed to watch this ticket.');
    });

    return () => {
      socket.disconnect();
    };
  }, [token, activeTicketId]);

  return (
    <main className="page">
      <header>
        <h1>DeskOps</h1>
        <p>Ticket and comment demo</p>
      </header>

      {!user ? (
        <form className="panel" onSubmit={handleLogin}>
          <h2>Sign in</h2>

          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>

          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>

          <button type="submit">Sign in</button>
        </form>
      ) : (
        <>
          <section className="panel">
            <div className="toolbar">
             <div>
                <p>
                  Signed in as <strong>{user.role}</strong>
                </p>
                <small>User ID: {user.userId}</small>
                <br />
                <small>Organisation ID: {user.organisationId}</small>
              </div>
              <button className="secondary" onClick={handleLogout}>
                Sign out
              </button>
            </div>

            <form onSubmit={handleLoadTicket}>
              <label>
                Ticket ID
                <input
                  value={ticketIdInput}
                  onChange={(event) => setTicketIdInput(event.target.value)}
                  placeholder="Paste a ticket ID"
                  required
                />
              </label>
              <button type="submit">Load ticket</button>
            </form>
          </section>

          {ticket && (
            <section className="panel">
              <div className="toolbar">
                <h2>{ticket.title}</h2>
                <span className={isLive ? 'live' : 'offline'}>
                  {isLive ? 'Live' : 'Connecting'}
                </span>
              </div>

              <p>{ticket.description}</p>
              <p>
                Status: <strong>{ticket.status}</strong>
                {ticket.isBlocking && ' · Blocking'}
              </p>

              <h3>Comments</h3>
              {comments.length === 0 ? (
                <p>No comments yet.</p>
              ) : (
                <ul className="comments">
                  {comments.map((comment) => (
                    <li key={comment.id}>
                      <span className="badge">{comment.visibility}</span>
                      <p>{comment.body}</p>
                      <small>{new Date(comment.createdAt).toLocaleString()}</small>
                    </li>
                  ))}
                </ul>
              )}

              <form onSubmit={handleAddComment}>
                <label>
                  Comment visibility
                  <select
                    value={visibility}
                    onChange={(event) =>
                      setVisibility(event.target.value as 'PUBLIC' | 'INTERNAL')
                    }
                  >
                    <option value="PUBLIC">Public</option>
                    {user.role !== 'RESIDENT' && (
                      <option value="INTERNAL">Internal note</option>
                    )}
                  </select>
                </label>

                <label>
                  Comment
                  <textarea
                    value={commentBody}
                    onChange={(event) => setCommentBody(event.target.value)}
                    required
                  />
                </label>

                <button type="submit">Add comment</button>
              </form>
            </section>
          )}
        </>
      )}

      {message && <p className="message">{message}</p>}
    </main>
  );
}

export default App;