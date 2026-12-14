@echo off
chcp 65001 >nul
echo Создание структуры проекта Prism...

:: Корневые файлы
echo. > index.html
echo. > README.md

:: CSS
mkdir css 2>nul
echo. > css\variables.css
echo. > css\reset.css
echo. > css\layout.css

:: Компоненты
mkdir components 2>nul

mkdir components\button 2>nul
echo. > components\button\button.css
echo. > components\button\button.js

mkdir components\input 2>nul
echo. > components\input\input.css
echo. > components\input\input.js

mkdir components\textarea 2>nul
echo. > components\textarea\textarea.css
echo. > components\textarea\textarea.js

mkdir components\select 2>nul
echo. > components\select\select.css
echo. > components\select\select.js

mkdir components\modal 2>nul
echo. > components\modal\modal.css
echo. > components\modal\modal.js

mkdir components\toast 2>nul
echo. > components\toast\toast.css
echo. > components\toast\toast.js

mkdir components\card 2>nul
echo. > components\card\card.css
echo. > components\card\card.js

mkdir components\tabs 2>nul
echo. > components\tabs\tabs.css
echo. > components\tabs\tabs.js

mkdir components\accordion 2>nul
echo. > components\accordion\accordion.css
echo. > components\accordion\accordion.js

mkdir components\form-group 2>nul
echo. > components\form-group\form-group.css
echo. > components\form-group\form-group.js

:: Страницы
mkdir pages 2>nul

mkdir pages\chat 2>nul
echo. > pages\chat\chat.css
echo. > pages\chat\chat.js

mkdir pages\settings 2>nul
echo. > pages\settings\settings.css
echo. > pages\settings\settings.js
echo. > pages\settings\providers.js
echo. > pages\settings\rules.js
echo. > pages\settings\github.js
echo. > pages\settings\data.js

mkdir pages\preview 2>nul
echo. > pages\preview\preview.css
echo. > pages\preview\preview.js

:: Сервисы
mkdir services 2>nul
echo. > services\ai-client.js
echo. > services\github-core.js
echo. > services\github-sync.js
echo. > services\github-history.js
echo. > services\model-loader.js
echo. > services\proxy-helper.js
echo. > services\key-rotator.js

:: Ядро
mkdir core 2>nul
echo. > core\storage.js
echo. > core\chat-store.js
echo. > core\project-fs.js
echo. > core\presets.js

:: JS
mkdir js 2>nul
echo. > js\app.js

:: Утилиты
mkdir tools 2>nul
echo. > tools\sandbox.js
echo. > tools\code-parser.js
echo. > tools\diff-engine.js
echo. > tools\voice-input.js
echo. > tools\markdown.js
echo. > tools\highlight.js
echo. > tools\dom.js
echo. > tools\icons.js
echo. > tools\theme.js

echo.
echo ✅ Структура создана успешно!
echo.
pause