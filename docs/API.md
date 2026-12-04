# API игры «Выше или ниже»

Формат: JSON, кодировка UTF-8. Адреса начинаются с /api.
Ошибки всегда приходят в виде { "error": { "code": "КОД", "message": "Текст" } }.

## GET /api/categories

Список категорий.

Ответ 200:
{ "categories": [ { "id": 1, "slug": "films", "name": "Фильмы", "unit": "млн $" } ] }

slug есть, если название категории в БД совпадает с одним из: Фильмы, Знаменитости, Страны, Видеоигры, Музыка (см. server/categories.js). Иначе slug равен null, и категорию можно открыть по id.

## POST /api/game/start

Начало игры. Тело запроса: { "category": "films" } или { "category": 1 } (slug или числовой id категории).

Ответ 200:
{
  "gameId": "b6c1...",
  "category": "films",
  "score": 0,
  "left":  { "id": 3, "name": "Аватар", "image": "/img/avatar.jpg", "unit": "млрд $" },
  "right": { "id": 8, "name": "Титаник", "image": "/img/titanic.jpg", "unit": "млрд $" }
}

Значения показателя в ответе нет: они хранятся только на сервере.
gameId нужно передавать в каждом следующем запросе.

## POST /api/game/answer

Ответ игрока. Тело запроса: { "gameId": "b6c1...", "choiceId": 3 }

Ответ 200, верно, игра продолжается:
{
  "correct": true,
  "correctId": 3,
  "score": 1,
  "finished": false,
  "revealed": [ { "id": 3, "value": 2923 }, { "id": 8, "value": 2264 } ],
  "left":  { ... },   // выбранная карточка остаётся на своём месте
  "right": { ... }    // невыбранная заменена новой
}

Ответ 200, неверно:
{ "correct": false, "correctId": 3, "score": 0, "finished": true, "result": "lost", "revealed": [ ... ] }

Ответ 200, объекты закончились:
{ "correct": true, "correctId": 3, "score": 14, "finished": true, "result": "won", "revealed": [ ... ] }

После finished: true игра удалена, повторный ответ вернёт GAME_NOT_FOUND.
Клиент форматирует числа сам (разделители, «млн», «млрд»).

## Коды ошибок

400 INVALID_CATEGORY: категория не указана
400 INVALID_CHOICE: такой карточки нет в текущем раунде
400 BAD_JSON: тело запроса не является корректным JSON
404 CATEGORY_NOT_FOUND: такой категории нет
404 GAME_NOT_FOUND: игра не найдена, завершена или устарела (хранится 30 минут без активности)
404 NOT_FOUND: неизвестный адрес API
409 NOT_ENOUGH_OBJECTS: в категории меньше двух объектов с разными значениями
500 SERVER_ERROR: внутренняя ошибка

## Правила игры на сервере

1. Первая пара: два разных объекта с разными значениями, сторона случайная.
2. Верный ответ: счёт +1, выбранная карточка остаётся, невыбранная заменяется ещё не показанным объектом, значение которого не равно значению оставшейся карточки.
3. Если подходящих объектов не осталось, игра завершается победой. При 15 объектах и разных значениях максимум 14 очков.
4. Неверный ответ завершает игру.
5. Счёт считается только на сервере, клиент его не присылает.

## Схема БД, с которой работает игра

categories(id, name, unit)
items(id, name, category_id, value, image_url)

Объекты с value = NULL в игре не участвуют. Таблицы users и records в игровой логике пока не используются: сохранение рекорда подключается через onFinish в server.js (этап 3, Ефимович).

## Что нужно от остальных участников

Ковш и Ефимович: названия категорий в таблице categories должны быть Фильмы, Знаменитости, Страны, Видеоигры, Музыка (регистр не важен), иначе ссылки game.html?category=films не найдут категорию. Единицы измерения (unit) и value (целое число) заполняются для каждого объекта; для «млрд $» удобнее хранить значение в млн $, чтобы не терять точность.

Галуза: вызовы fetch по этому описанию; id карточек использовать как choiceId.

## Пользовательские игры

Создавать игры, смотреть «Мои игры» и удалять могут только вошедшие игроки (иначе 401 UNAUTHORIZED).
Играть в игру «по ссылке» может и гость, но результат гостя нигде не сохраняется.
Игра «только я» доступна только автору (иначе 403 PRIVATE_GAME). Рекорды таких игр не попадают в таблицы лидеров категорий.

POST /api/custom-games (JSON), создание. Ответ 201: { "game": { code, title, ... } }
{ "title": "Самые высокие здания", "description": "", "question": "У какого здания высота больше?",
  "unit": "м", "icon": "🏙️", "color": "#22d3ee", "access": "link" | "private", "showValues": true,
  "items": [ { "name": "Бурдж-Халифа", "value": 828, "image": "https://..." }, ... ] }
Правила: минимум 2 карточки с разными значениями, не больше 30; пустые строки пропускаются; картинка только http(s);
название до 60 символов, вопрос до 120, описание до 200, единица до 20; не больше 20 игр на пользователя.

GET /api/custom-games/mine, список своих игр (для профиля): { "games": [ { code, title, description, icon, color, access, itemsCount, players, myBest, myGames, createdAt } ] }
GET /api/custom-games/:code, описание игры: { "game": { code, title, question, unit, icon, color, access, showValues, itemsCount, creator, isCreator, myBest, myGames } }
POST /api/custom-games/:code/start, первый раунд (формат как у /api/game/start); дальше /api/game/answer без изменений.
  Если автор отключил «показывать значение после ответа», revealed[].value приходит как null.
GET /api/custom-games/:code/leaderboard, топ-10 игры: { "game": {...}, "entries": [ { place, name, score } ] }
DELETE /api/custom-games/:code, удаление (только автор). Ответ { "ok": true }

Ошибки: 400 INVALID_GAME, INVALID_ITEM, INVALID_ITEMS, NOT_ENOUGH_ITEMS, INVALID_ACCESS, INVALID_CODE;
401 UNAUTHORIZED; 403 PRIVATE_GAME, NOT_CREATOR; 404 CUSTOM_GAME_NOT_FOUND; 409 TOO_MANY_GAMES.

## Страницы

game.html?category=films | game.html?custom=КОД: игра категории или пользовательская игра.
result.html?result=won|lost&score=7&record=12&isNew=1&category=films (или &custom=КОД): экран результата; победа и поражение выглядят по-разному.
profile.html: личный кабинет (только для вошедших), список «Мои игры», ссылка на create-game.html. Ник вошедшего в шапке ведёт на profile.html.
