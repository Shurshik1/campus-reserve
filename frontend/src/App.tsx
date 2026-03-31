import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import toast, { Toaster } from 'react-hot-toast';

const socket = io('http://localhost:5000');

interface User { id: number; name: string; email: string; role: 'ADMIN' | 'STUDENT'; }
interface Resource { id: number; name: string; isAvailable: boolean; }
interface Booking { id: number; userId: number; resourceId: number; startTime: string; endTime: string; user: { name: string }; resource: { name: string }; }

function App() {
  // Авторизація
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [viewOffset, setViewOffset] = useState(0); // 0 - сьогодні, 1 - завтра...

  // Навігація та дані
  const [activeTab, setActiveTab] = useState<'home' | 'profile' | 'admin'>('home');
  const [resources, setResources] = useState<Resource[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  
  // Бронювання та адмінка
  const [selectedStart, setSelectedStart] = useState('');
  const [selectedEnd, setSelectedEnd] = useState('');
  const [newResourceName, setNewResourceName] = useState('');

  // 1. ЗАВАНТАЖЕННЯ ДАНИХ ТА WEBSOCKETS
  const refreshData = () => {
    fetch('http://localhost:5000/api/resources').then(res => res.json()).then(setResources);
    fetch('http://localhost:5000/api/bookings').then(res => res.json()).then(setBookings);
  };

  useEffect(() => {
    const savedUser = localStorage.getItem('campus_user');
    const savedToken = localStorage.getItem('campus_token');
    if (savedUser && savedToken) {
      setUser(JSON.parse(savedUser));
      setToken(savedToken);
    }
    refreshData();

    socket.on('resource_updated', refreshData);
    socket.on('booking_created', refreshData);
    socket.on('booking_removed', refreshData);

    return () => { socket.off('resource_updated'); socket.off('booking_created'); socket.off('booking_removed'); };
  }, []);

  // 2. ФУНКЦІЇ АВТОРИЗАЦІЇ
  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
    const body = authMode === 'login' ? { email, password } : { email, name, password };

    const res = await fetch(`http://localhost:5000${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    const data = await res.json();
    if (data.error) {
      toast.error(data.error);
    } else {
      setUser(data.user);
      setToken(data.token);
      localStorage.setItem('campus_user', JSON.stringify(data.user));
      localStorage.setItem('campus_token', data.token); // ЗБЕРІГАЄМО ТОКЕН!
      toast.success(authMode === 'login' ? `З поверненням, ${data.user.name}!` : 'Реєстрація успішна!');
      setEmail(''); setPassword(''); setName('');
    }
  };

  const handleLogout = () => {
    setUser(null); setToken(null);
    localStorage.removeItem('campus_user'); localStorage.removeItem('campus_token');
    setActiveTab('home');
  };

  // 3. ФУНКЦІЇ З ТОКЕНОМ (ЗАХИЩЕНІ)
  // Додаємо { Authorization: `Bearer ${token}` } до кожного запиту!
  const authHeaders = { 
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${token}` 
  };

  const handleBook = async (id: number) => {
    if (!selectedStart || !selectedEnd) return toast.error("Оберіть час!");
    const res = await fetch('http://localhost:5000/api/book', {
      method: 'POST', headers: authHeaders,
      body: JSON.stringify({ resourceId: id, startTime: new Date(selectedStart).toISOString(), endTime: new Date(selectedEnd).toISOString() })
    });
    const data = await res.json();
    if (data.error) toast.error(data.error);
    else toast.success("Заброньовано!");
  };

  const handleCancelBooking = async (id: number) => {
    if (confirm("Точно скасувати?")) {
      const res = await fetch(`http://localhost:5000/api/bookings/${id}`, { method: 'DELETE', headers: authHeaders });
      if (res.ok) toast.success("Скасовано");
      else toast.error("Помилка");
    }
  };

  const handleAddResource = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('http://localhost:5000/api/resources', {
      method: 'POST', headers: authHeaders, body: JSON.stringify({ name: newResourceName })
    });
    if (res.ok) { toast.success(`Додано!`); setNewResourceName(''); }
    else toast.error("Помилка");
  };

  const handleDeleteResource = async (id: number) => {
    if (confirm("Видалити аудиторію?")) {
      await fetch(`http://localhost:5000/api/resources/${id}`, { method: 'DELETE', headers: authHeaders });
      toast.success("Видалено");
    }
  };

  // --- ЕКРАН АВТОРИЗАЦІЇ ---
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center p-6 font-sans text-slate-900">
        <Toaster position="top-center" />
        <div className="bg-white p-10 rounded-[2rem] shadow-2xl w-full max-w-md">
          <h1 className="text-4xl font-black text-center mb-2 tracking-tighter">Reserve.io</h1>
          <p className="text-center text-slate-500 mb-8 font-medium">
            {authMode === 'login' ? 'Увійдіть до свого акаунту' : 'Створіть новий акаунт'}
          </p>
          
          <form onSubmit={handleAuth} className="space-y-4">
            {authMode === 'register' && (
              <input required placeholder="Ваше ім'я" value={name} onChange={e => setName(e.target.value)} className="w-full border-2 border-slate-100 p-4 rounded-xl outline-none focus:border-blue-500 transition" />
            )}
            <input required type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} className="w-full border-2 border-slate-100 p-4 rounded-xl outline-none focus:border-blue-500 transition" />
            <input required type="password" placeholder="Пароль" value={password} onChange={e => setPassword(e.target.value)} className="w-full border-2 border-slate-100 p-4 rounded-xl outline-none focus:border-blue-500 transition" />
            
            <button type="submit" className="w-full bg-blue-600 text-white font-bold py-4 rounded-xl hover:bg-blue-700 transition shadow-lg shadow-blue-100 mt-4">
              {authMode === 'login' ? 'Увійти' : 'Зареєструватися'}
            </button>
          </form>

          <div className="mt-6 text-center text-sm font-medium text-slate-500">
            {authMode === 'login' ? "Немає акаунту? " : "Вже є акаунт? "}
            <button onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')} className="text-blue-600 hover:underline">
              {authMode === 'login' ? 'Створити зараз' : 'Увійти'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Сортуємо бронювання, щоб спочатку йшли поточного користувача
  const myBookings = bookings.filter(b => b.userId === user.id);

  // --- ОСНОВНИЙ ЕКРАН З ВЛАДКАМИ ---
  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900 flex flex-col">
      <Toaster position="bottom-right" />

      {/* ШАПКА ТА НАВІГАЦІЯ */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-10 shadow-sm">
        <div className="max-w-6xl mx-auto px-6 h-20 flex justify-between items-center">
          <h1 className="text-2xl font-black tracking-tight text-blue-600">Reserve.io 🏫</h1>
          
          {/* Меню вкладок */}
          <nav className="hidden md:flex gap-2">
            <button onClick={() => setActiveTab('home')} className={`px-4 py-2 rounded-lg font-bold transition ${activeTab === 'home' ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:bg-slate-50'}`}>Головна</button>
            <button onClick={() => setActiveTab('profile')} className={`px-4 py-2 rounded-lg font-bold transition ${activeTab === 'profile' ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:bg-slate-50'}`}>Мій кабінет</button>
            {user.role === 'ADMIN' && (
              <button onClick={() => setActiveTab('admin')} className={`px-4 py-2 rounded-lg font-bold transition ${activeTab === 'admin' ? 'bg-amber-100 text-amber-700' : 'text-slate-500 hover:bg-slate-50'}`}>Адмін-панель</button>
            )}
          </nav>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <p className="text-sm font-bold text-slate-900">{user.name}</p>
              <p className="text-[10px] uppercase tracking-widest font-black text-slate-400">{user.role}</p>
            </div>
            <button onClick={handleLogout} className="p-2 text-slate-400 hover:text-red-500 transition bg-slate-50 rounded-lg border border-slate-200">
              Вийти
            </button>
          </div>
        </div>
        {/* Мобільне меню */}
        <div className="md:hidden flex overflow-x-auto px-4 py-2 border-t border-slate-100 bg-slate-50">
           <button onClick={() => setActiveTab('home')} className={`whitespace-nowrap px-4 py-2 rounded-lg text-sm font-bold ${activeTab === 'home' ? 'bg-white shadow-sm' : 'text-slate-500'}`}>Головна</button>
           <button onClick={() => setActiveTab('profile')} className={`whitespace-nowrap px-4 py-2 rounded-lg text-sm font-bold ${activeTab === 'profile' ? 'bg-white shadow-sm' : 'text-slate-500'}`}>Мій кабінет</button>
           {user.role === 'ADMIN' && <button onClick={() => setActiveTab('admin')} className={`whitespace-nowrap px-4 py-2 rounded-lg text-sm font-bold ${activeTab === 'admin' ? 'bg-white shadow-sm text-amber-600' : 'text-slate-500'}`}>Адмінка</button>}
        </div>
      </header>

      <main className="max-w-6xl mx-auto w-full p-6 flex-1 mt-6">
        
        {/* ВКАЛАДКА: ГОЛОВНА (Бронювання) */}
        {activeTab === 'home' && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="mb-10 bg-white p-6 rounded-3xl shadow-sm border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-black uppercase text-slate-400 mb-2">📅 Початок занять</label>
                <input type="datetime-local" value={selectedStart} onChange={e => setSelectedStart(e.target.value)} className="w-full bg-slate-50 p-4 rounded-xl border border-slate-200 focus:border-blue-500 outline-none" />
              </div>
              <div>
                <label className="block text-xs font-black uppercase text-slate-400 mb-2">🏁 Завершення</label>
                <input type="datetime-local" value={selectedEnd} onChange={e => setSelectedEnd(e.target.value)} className="w-full bg-slate-50 p-4 rounded-xl border border-slate-200 focus:border-blue-500 outline-none" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
  {resources.map(res => {
    // 1. Розраховуємо дату для відображення
    const displayDate = new Date();
    displayDate.setDate(displayDate.getDate() + viewOffset);
    const dateStr = displayDate.toLocaleDateString('uk-UA');
    
    // Перевіряємо, чи це "Сьогодні" для гарного заголовку
    const isToday = viewOffset === 0;
    const dayLabel = isToday ? "Сьогодні" : viewOffset === 1 ? "Завтра" : dateStr;

    // 2. Фільтруємо бронювання саме для цієї аудиторії на обрану дату
    const roomBookings = bookings.filter(b => 
      b.resourceId === res.id && 
      new Date(b.startTime).toLocaleDateString('uk-UA') === dateStr
    );

    const hours = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];

    return (
      <div key={res.id} className="group p-6 rounded-[2rem] bg-white shadow-sm border border-slate-200 hover:shadow-xl transition-all flex flex-col justify-between">
        <div>
          <h3 className="text-xl font-black text-slate-800 mb-4">{res.name}</h3>

          {/* --- МІНІ-КАЛЕНДАР З ПЕРЕМИКАЧЕМ --- */}
          <div className="mb-6">
            <div className="flex justify-between items-center mb-2">
              <p className="text-[10px] font-black uppercase text-slate-400 tracking-widest">
                Графік: <span className="text-blue-600">{dayLabel}</span>
              </p>
              
              {/* Стрілочки перемикання */}
              <div className="flex gap-2">
                <button 
                  onClick={() => setViewOffset(prev => Math.max(0, prev - 1))}
                  className="text-slate-300 hover:text-blue-500 transition px-1"
                  disabled={viewOffset === 0}
                >
                  ←
                </button>
                <button 
                  onClick={() => setViewOffset(prev => prev + 1)}
                  className="text-slate-300 hover:text-blue-500 transition px-1"
                >
                  →
                </button>
              </div>
            </div>

            <div className="flex gap-1 h-3">
              {hours.map(hour => {
                const isBusy = roomBookings.some(b => {
                  const start = new Date(b.startTime).getHours();
                  const end = new Date(b.endTime).getHours();
                  return hour >= start && hour < end;
                });

                return (
                  <div 
                    key={hour} 
                    title={`${hour}:00`}
                    className={`flex-1 rounded-sm transition-all duration-300 ${
                      isBusy ? 'bg-red-400 shadow-[0_0_8px_rgba(248,113,113,0.4)]' : 'bg-emerald-100 hover:bg-emerald-200'
                    }`}
                  />
                );
              })}
            </div>
            <div className="flex justify-between mt-1 text-[8px] font-bold text-slate-300 uppercase">
              <span>8:00</span>
              <span>20:00</span>
            </div>
          </div>
        </div>

        <button onClick={() => handleBook(res.id)} className="w-full bg-slate-900 text-white py-3 rounded-xl font-bold hover:bg-blue-600 transition active:scale-95 mt-auto">
          Забронювати
        </button>
      </div>
    );
  })}
</div>
          </div>
        )}

        {/* ВКАЛАДКА: МІЙ КАБІНЕТ */}
        {activeTab === 'profile' && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <h2 className="text-3xl font-black text-slate-800 mb-6">Мої заявки</h2>
            {myBookings.length === 0 ? (
              <div className="bg-white p-12 rounded-3xl text-center border border-slate-200">
                <p className="text-slate-400 font-medium text-lg">У вас поки немає бронювань.</p>
                <button onClick={() => setActiveTab('home')} className="mt-4 text-blue-600 font-bold hover:underline">Перейти до розкладу</button>
              </div>
            ) : (
              <div className="grid gap-4">
                {myBookings.map(b => (
                  <div key={b.id} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row justify-between sm:items-center gap-4 hover:border-blue-300 transition">
                    <div>
                      <p className="text-xl font-black text-slate-800">{b.resource?.name}</p>
                      <p className="text-slate-500 font-medium mt-1">
                        {new Date(b.startTime).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' })} — {new Date(b.endTime).toLocaleTimeString('uk-UA', { timeStyle: 'short' })}
                      </p>
                    </div>
                    <button onClick={() => handleCancelBooking(b.id)} className="px-6 py-3 bg-red-50 text-red-600 rounded-xl font-bold hover:bg-red-500 hover:text-white transition">Скасувати</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ВКАЛАДКА: АДМІН-ПАНЕЛЬ */}
        {activeTab === 'admin' && user.role === 'ADMIN' && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-8">
            <div className="bg-amber-50 p-8 rounded-3xl border border-amber-200">
              <h2 className="text-2xl font-black text-amber-900 mb-6">Керування аудиторіями</h2>
              <form onSubmit={handleAddResource} className="flex flex-col sm:flex-row gap-4 mb-8">
                <input required placeholder="Назва нової локації" value={newResourceName} onChange={e => setNewResourceName(e.target.value)} className="flex-1 p-4 rounded-xl border border-amber-200 outline-none focus:border-amber-500" />
                <button type="submit" className="bg-amber-600 text-white px-8 py-4 rounded-xl font-black hover:bg-amber-700 transition">Додати</button>
              </form>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {resources.map(res => (
                  <div key={res.id} className="bg-white p-4 rounded-xl border border-amber-100 flex justify-between items-center shadow-sm">
                    <span className="font-bold text-slate-700">{res.name}</span>
                    <button onClick={() => handleDeleteResource(res.id)} className="text-red-500 hover:bg-red-50 p-2 rounded-lg transition">✕</button>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white p-8 rounded-3xl border border-slate-200">
              <h2 className="text-2xl font-black text-slate-800 mb-6">Всі бронювання (Повний контроль)</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 text-slate-400 text-xs uppercase font-black">
                    <tr>
                      <th className="p-4 rounded-tl-xl">Студент</th><th className="p-4">Локація</th><th className="p-4">Час</th><th className="p-4 rounded-tr-xl text-right">Дія</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bookings.map(b => (
                      <tr key={b.id} className="hover:bg-slate-50">
                        <td className="p-4 font-bold text-slate-700">{b.user?.name}</td>
                        <td className="p-4 text-slate-500">{b.resource?.name}</td>
                        <td className="p-4 text-sm font-medium">{new Date(b.startTime).toLocaleString('uk-UA')}</td>
                        <td className="p-4 text-right">
                          <button onClick={() => handleCancelBooking(b.id)} className="text-red-500 font-bold text-xs hover:underline">Видалити</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

      </main>
    </div>
  );
}

export default App;