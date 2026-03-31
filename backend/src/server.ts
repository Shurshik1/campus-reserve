import express from 'express';
import cors from 'cors';
import http from 'http';
import { Server, Socket } from 'socket.io';
import { PrismaClient } from '@prisma/client';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

dotenv.config();

const connectionString = process.env.DATABASE_URL;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool as any);
const prisma = new PrismaClient({ adapter });
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-campus-key';

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

io.on('connection', (socket: Socket) => {
  console.log('⚡ Новий клієнт підключився до WebSocket:', socket.id);
});

// --- MIDDLEWARE ---
const authenticateToken = (req: any, res: any, next: any) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ error: 'Потрібна авторизація (немає токена)' });

  jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
    if (err) return res.status(403).json({ error: 'Токен недійсний або прострочений' });
    req.user = user;
    next();
  });
};

// --- РОУТИ ---

app.post('/api/auth/register', async (req, res) => {
  const { email, name, password } = req.body;
  const ADMIN_EMAIL = "pro100proserga@gmail.com".toLowerCase();

  try {
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) return res.status(400).json({ error: 'Email вже використовується' });

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        email,
        name,
        password: hashedPassword,
        role: email.toLowerCase() === ADMIN_EMAIL ? 'ADMIN' : 'STUDENT'
      }
    });

    const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role }, token });
  } catch (error) {
    res.status(500).json({ error: 'Помилка реєстрації' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) return res.status(400).json({ error: 'Користувача не знайдено' });

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) return res.status(400).json({ error: 'Невірний пароль' });

    const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '24h' });
    res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role }, token });
  } catch (error) {
    res.status(500).json({ error: 'Помилка входу' });
  }
});

app.post('/api/resources', authenticateToken, async (req: any, res: any) => {
  try {
    // Тільки адмін може створювати аудиторії
    if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Тільки адмін може створювати локації' });

    const { name } = req.body;
    const newResource = await prisma.resource.create({ data: { name, isAvailable: true } });
    io.emit('resource_updated', newResource); 
    res.json(newResource);
  } catch (error) {
    res.status(500).json({ error: 'Помилка створення ресурсу' });
  }
});

app.get('/api/resources', async (req, res) => {
  const resources = await prisma.resource.findMany({ orderBy: { id: 'asc' } });
  res.json(resources);
});

app.post('/api/book', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.id;
  const { resourceId, startTime, endTime } = req.body;

  try {
    const start = new Date(startTime);
    const end = new Date(endTime);

    if (start < new Date()) return res.status(400).json({ error: 'Не можна бронювати у минулому' });
    if (end <= start) return res.status(400).json({ error: 'Кінець має бути пізніше початку' });

    const result = await prisma.$transaction(async (tx) => {
      const overlapping = await tx.booking.findFirst({
        where: { resourceId: resourceId, AND: [ { startTime: { lt: end } }, { endTime: { gt: start } } ] }
      });

      if (overlapping) throw new Error('Цей час уже зайнятий іншим бронюванням!');

      const booking = await tx.booking.create({
        data: { userId, resourceId, startTime: start, endTime: end },
        include: { user: true, resource: true }
      });

      const updatedResource = await tx.resource.update({
        where: { id: resourceId }, data: { isAvailable: false }
      });

      return { booking, updatedResource };
    });

    io.emit('booking_created', result.booking);
    io.emit('resource_updated', result.updatedResource);
    res.json({ message: 'Заброньовано успішно!', data: result });
  } catch (error: any) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/release', authenticateToken, async (req: any, res: any) => {
  const { resourceId } = req.body;
  try {
    const updatedResource = await prisma.$transaction(async (tx) => {
      await tx.booking.deleteMany({ where: { resourceId } });
      return await tx.resource.update({ where: { id: resourceId }, data: { isAvailable: true } });
    });

    io.emit('booking_removed', { resourceId });
    io.emit('resource_updated', updatedResource);
    res.json({ message: 'Аудиторію звільнено!', data: updatedResource });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/bookings', async (req, res) => {
  try {
    const bookings = await prisma.booking.findMany({
      include: { user: true, resource: true },
      orderBy: { id: 'desc' }
    });
    res.json(bookings);
  } catch (error) {
    res.status(500).json({ error: 'Помилка історії' });
  }
});

app.delete('/api/bookings/:id', authenticateToken, async (req: any, res: any) => {
  const { id } = req.params;
  try {
    await prisma.booking.delete({ where: { id: Number(id) } });
    io.emit('booking_removed', { id });
    res.json({ message: 'Бронювання скасовано' });
  } catch (error) {
    res.status(500).json({ error: 'Помилка при видаленні' });
  }
});

app.delete('/api/resources/:id', authenticateToken, async (req: any, res: any) => {
  const requesterId = req.user.id;
  const { id } = req.params;

  try {
    const requester = await prisma.user.findUnique({ where: { id: requesterId } });
    if (requester?.role !== 'ADMIN') return res.status(403).json({ error: 'Доступ заборонено! Ви не адмін.' });

    await prisma.booking.deleteMany({ where: { resourceId: Number(id) } });
    await prisma.resource.delete({ where: { id: Number(id) } });
    
    io.emit('resource_updated', { deleted: id });
    res.json({ message: 'Видалено адміном' });
  } catch (error) {
    res.status(500).json({ error: 'Помилка' });
  }
});

app.post('/api/resources/reset', async (req, res) => {
  try {
    await prisma.booking.deleteMany({});
    await prisma.resource.updateMany({ data: { isAvailable: true } });
    io.emit('resource_updated', { reset: true });
    res.json({ message: 'Скинуто!' });
  } catch (error) {
    res.status(500).json({ error: 'Помилка скидання' });
  }
});

const PORT = 5000;
server.listen(PORT, () => {
  console.log(`🚀 Сервер запущено на http://localhost:${PORT}`);
});