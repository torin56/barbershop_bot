import TelegramBot from 'node-telegram-bot-api';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const BOT_TOKEN = process.env.BOT_TOKEN;
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;

if (!8830774647:AAEeMnaKwYbGEooUCL-mB82YkkPdFIC2j5s) {
  console.error('8830774647:AAEeMnaKwYbGEooUCL-mB82YkkPdFIC2j5s.env');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const bot = new TelegramBot(BOT_TOKEN, { polling: true });

const userStates = new Map();

const WORKING_HOURS_START = 9;
const WORKING_HOURS_END = 20;

function getMainMenu() {
  return {
    reply_markup: {
      keyboard: [
        ['Записаться на стрижку'],
        ['Мои записи', 'Наши услуги'],
        ['Отменить запись'],
      ],
      resize_keyboard: true,
    },
  };
}

async function getServices() {
  const { data, error } = await supabase.from('services').select('*').order('price');
  if (error) {
    console.error('Ошибка загрузки услуг:', error);
    return [];
  }
  return data || [];
}

async function getUserBookings(chatId) {
  const { data, error } = await supabase
    .from('bookings')
    .select('*, services(name)')
    .eq('telegram_chat_id', chatId)
    .in('status', ['pending', 'confirmed'])
    .order('booking_date', { ascending: true });
  if (error) {
    console.error('Ошибка загрузки записей:', error);
    return [];
  }
  return data || [];
}

async function isSlotAvailable(date, time, excludeId = null) {
  let query = supabase
    .from('bookings')
    .select('id')
    .eq('booking_date', date)
    .eq('booking_time', time)
    .in('status', ['pending', 'confirmed']);
  if (excludeId) {
    query = query.neq('id', excludeId);
  }
  const { data, error } = await query;
  if (error) {
    console.error('Ошибка проверки слота:', error);
    return false;
  }
  return (data || []).length === 0;
}

function formatDateRu(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', weekday: 'long' });
}

bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  await bot.sendMessage(
    chatId,
    `Привет, ${msg.from.first_name || 'друг'}! 👋\n\nДобро пожаловать в нашу барбершоп! Здесь ты можешь записаться на стрижку, посмотреть услуги и управлять своими записями.`,
    getMainMenu()
  );
});

bot.onText(/Наши услуги/, async (msg) => {
  const chatId = msg.chat.id;
  const services = await getServices();
  if (services.length === 0) {
    await bot.sendMessage(chatId, 'Пока услуг нет.', getMainMenu());
    return;
  }
  let text = '💈 Наши услуги:\n\n';
  for (const s of services) {
    text += `• ${s.name} — ${s.price}₽ (${s.duration_minutes} мин)\n`;
  }
  await bot.sendMessage(chatId, text, getMainMenu());
});

bot.onText(/Мои записи/, async (msg) => {
  const chatId = msg.chat.id;
  const bookings = await getUserBookings(chatId);
  if (bookings.length === 0) {
    await bot.sendMessage(chatId, 'У тебя пока нет активных записей.', getMainMenu());
    return;
  }
  let text = '📋 Твои записи:\n\n';
  for (const b of bookings) {
    const statusText = b.status === 'confirmed' ? '✅ Подтверждена' : '⏳ Ожидает подтверждения';
    text += `📅 ${formatDateRu(b.booking_date)} в ${b.booking_time.slice(0, 5)}\n`;
    text += `💈 ${b.services?.name || 'Услуга'}\n`;
    text += `${statusText}\n\n`;
  }
  await bot.sendMessage(chatId, text, getMainMenu());
});

bot.onText(/Записаться на стрижку/, async (msg) => {
  const chatId = msg.chat.id;
  const services = await getServices();
  if (services.length === 0) {
    await bot.sendMessage(chatId, 'К сожалению, сейчас нет доступных услуг.', getMainMenu());
    return;
  }
  userStates.set(chatId, { step: 'select_service' });
  const buttons = services.map((s) => [
    { text: `${s.name} — ${s.price}₽`, callback_data: `service_${s.id}` },
  ]);
  await bot.sendMessage(chatId, 'Выбери услугу:', {
    reply_markup: { inline_keyboard: buttons },
  });
});

bot.onText(/Отменить запись/, async (msg) => {
  const chatId = msg.chat.id;
  const bookings = await getUserBookings(chatId);
  if (bookings.length === 0) {
    await bot.sendMessage(chatId, 'У тебя нет активных записей для отмены.', getMainMenu());
    return;
  }
  const buttons = bookings.map((b) => [
    { text: `${formatDateRu(b.booking_date)} ${b.booking_time.slice(0, 5)} — ${b.services?.name || 'Услуга'}`, callback_data: `cancel_${b.id}` },
  ]);
  await bot.sendMessage(chatId, 'Выбери запись для отмены:', {
    reply_markup: { inline_keyboard: buttons },
  });
});

bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const data = query.data;
  const msgId = query.message.message_id;

  await bot.answerCallbackQuery(query.id);

  if (data.startsWith('service_')) {
    const serviceId = data.replace('service_', '');
    const state = userStates.get(chatId) || {};
    state.step = 'enter_name';
    state.serviceId = serviceId;
    userStates.set(chatId, state);
    await bot.editMessageText('Введи свое имя:', { chat_id: chatId, message_id: msgId });
    return;
  }

  if (data.startsWith('cancel_')) {
    const bookingId = data.replace('cancel_', '');
    const { error } = await supabase.from('bookings').update({ status: 'cancelled' }).eq('id', bookingId);
    if (error) {
      await bot.sendMessage(chatId, 'Не удалось отменить запись. Попробуй позже.', getMainMenu());
      return;
    }
    await bot.editMessageText('Запись отменена.', { chat_id: chatId, message_id: msgId });
    await bot.sendMessage(chatId, 'Запись успешно отменена.', getMainMenu());
    return;
  }

  if (data.startsWith('date_')) {
    const date = data.replace('date_', '');
    const state = userStates.get(chatId) || {};
    state.date = date;
    state.step = 'select_time';
    userStates.set(chatId, state);

    const timeButtons = [];
    for (let h = WORKING_HOURS_START; h < WORKING_HOURS_END; h++) {
      for (const m of ['00', '30']) {
        const t = `${String(h).padStart(2, '0')}:${m}`;
        const available = await isSlotAvailable(date, t + ':00');
        if (available) {
          timeButtons.push([{ text: t, callback_data: `time_${t}` }]);
        }
      }
    }
    if (timeButtons.length === 0) {
      await bot.editMessageText('На эту дату нет свободного времени. Выбери другую.', {
        chat_id: chatId,
        message_id: msgId,
      });
      return;
    }
    await bot.editMessageText('Выбери время:', {
      chat_id: chatId,
      message_id: msgId,
      reply_markup: { inline_keyboard: timeButtons },
    });
    return;
  }

  if (data.startsWith('time_')) {
    const time = data.replace('time_', '');
    const state = userStates.get(chatId) || {};
    state.time = time + ':00';
    state.step = 'confirm';
    userStates.set(chatId, state);

    const { data: service } = await supabase.from('services').select('*').eq('id', state.serviceId).maybeSingle();

    const confirmText = `Подтверди запись:\n\n👤 ${state.name}\n💈 ${service?.name || 'Услуга'}\n📅 ${formatDateRu(state.date)}\n⏰ ${time}\n💰 ${service?.price || ''}₽`;

    await bot.editMessageText(confirmText, {
      chat_id: chatId,
      message_id: msgId,
      reply_markup: {
        inline_keyboard: [
          [{ text: '✅ Подтвердить', callback_data: 'confirm_booking' }],
          [{ text: '❌ Отмена', callback_data: 'abort_booking' }],
        ],
      },
    });
    return;
  }

  if (data === 'confirm_booking') {
    const state = userStates.get(chatId);
    if (!state) return;

    const available = await isSlotAvailable(state.date, state.time);
    if (!available) {
      await bot.editMessageText('Это время уже занято. Начни запись заново — /start', {
        chat_id: chatId,
        message_id: msgId,
      });
      userStates.delete(chatId);
      return;
    }

    const { error } = await supabase.from('bookings').insert({
      telegram_chat_id: chatId,
      customer_name: state.name,
      service_id: state.serviceId,
      booking_date: state.date,
      booking_time: state.time,
      status: 'pending',
    });

    if (error) {
      console.error('Ошибка создания записи:', error);
      await bot.editMessageText('Произошла ошибка при создании записи. Попробуй позже.', {
        chat_id: chatId,
        message_id: msgId,
      });
      await bot.sendMessage(chatId, 'Произошла ошибка. Попробуй позже.', getMainMenu());
      return;
    }

    userStates.delete(chatId);
    await bot.editMessageText('Запись создана! Ждем тебя в барбершопе.', {
      chat_id: chatId,
      message_id: msgId,
    });
    await bot.sendMessage(chatId, '✅ Запись успешно создана! Мы скоро подтвердим ее.', getMainMenu());
    return;
  }

  if (data === 'abort_booking') {
    userStates.delete(chatId);
    await bot.editMessageText('Запись отменена.', { chat_id: chatId, message_id: msgId });
    await bot.sendMessage(chatId, 'Запись отменена. Если передумаешь — пиши!', getMainMenu());
  }
});

bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const text = msg.text;
  if (!text) return;
  if (text.startsWith('/')) return;
  if (['Записаться на стрижку', 'Мои записи', 'Наши услуги', 'Отменить запись'].includes(text)) return;

  const state = userStates.get(chatId);
  if (!state) return;

  if (state.step === 'enter_name') {
    state.name = text.trim();
    state.step = 'enter_phone';
    userStates.set(chatId, state);
    await bot.sendMessage(chatId, 'Введи номер телефона (или отправь контакт):', {
      reply_markup: {
        keyboard: [[{ text: '📱 Отправить контакт', request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      },
    });
    return;
  }

  if (state.step === 'enter_phone') {
    state.phone = text.trim();
    state.step = 'select_date';
    userStates.set(chatId, state);
    await showDatePicker(chatId);
    return;
  }
});

bot.on('contact', async (msg) => {
  const chatId = msg.chat.id;
  const state = userStates.get(chatId);
  if (!state || state.step !== 'enter_phone') return;
  state.phone = msg.contact.phone_number;
  state.step = 'select_date';
  userStates.set(chatId, state);
  await showDatePicker(chatId);
});

async function showDatePicker(chatId) {
  const dates = [];
  const today = new Date();
  for (let i = 1; i <= 7; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const iso = d.toISOString().split('T')[0];
    const label = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', weekday: 'short' });
    dates.push([{ text: label, callback_data: `date_${iso}` }]);
  }
  await bot.sendMessage(chatId, 'Выбери дату:', {
    reply_markup: { inline_keyboard: dates },
  });
}

console.log('Барбер-бот запущен');
