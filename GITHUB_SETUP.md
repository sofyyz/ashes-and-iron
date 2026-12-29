# Публикация Ashes and Iron на GitHub

## 1. Подготовка

Установите Node.js 22 LTS и Git. В корне проекта выполните:

```bash
npm install
npm run typecheck
npm run lint
npm run test:simulation
npm run build
```

Команда `npm install` создаст `package-lock.json`; добавьте его в репозиторий, чтобы локальные установки были воспроизводимыми. В архиве CI использует `npm install`, поэтому первый push не сломается, даже если lock-файл ещё не создан. После добавления `package-lock.json` можно заменить эту команду в workflow на `npm ci`.

## 2. Создание репозитория

1. Откройте https://github.com/new.
2. Назовите репозиторий `ashes-and-iron`.
3. Выберите Public или Private.
4. Не добавляйте README, `.gitignore` или License при создании — они уже есть в проекте.

## 3. Отправка кода

В терминале из корневой папки игры выполните (замените `YOUR_USERNAME`):

```bash
git init
git add .
git status
git commit -m "Ashes and Iron 1.0.0: optimized game build"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/ashes-and-iron.git
git push -u origin main
```

Если папка уже является Git-репозиторием, не запускайте `git init` повторно; проверьте `git remote -v` и при необходимости добавьте или поменяйте `origin`.

## 4. Проверка GitHub Actions

После `git push` откройте вкладку **Actions** в GitHub. Workflow `.github/workflows/ci.yml` устанавливает зависимости, проверяет TypeScript, ESLint, запускает 60-секундный smoke-test симуляции в каждом режиме и выполняет production build.

## 5. Что не публиковать

- Не добавляйте `.env.local`, реальные пароли, ключи API и строки подключения к базе данных.
- Не добавляйте `node_modules/`, `.next/`, `dist/` и локальные логи.
- Для работы с PostgreSQL добавьте секрет `DATABASE_URL` в Settings → Secrets and variables → Actions/Environments, а не в исходники.

## 6. Релизный тег

После успешной проверки можно пометить сборку:

```bash
git tag -a v1.0.0 -m "Ashes and Iron 1.0.0"
git push origin v1.0.0
```

Это опубликует исходный код. GitHub Pages не запускает Next.js-серверную игру автоматически; для публичного сайта понадобится хостинг, поддерживающий Next.js (например, Vercel или собственный Node.js сервер).
