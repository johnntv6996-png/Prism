@echo off
chcp 65001 > nul

echo Создание структуры папок Prism 2.0...

mkdir css 2>nul
mkdir js\core 2>nul
mkdir js\entities 2>nul
mkdir js\adapters 2>nul
mkdir js\strategies 2>nul
mkdir js\engine 2>nul
mkdir js\ui 2>nul

echo Создание пустых файлов...

type nul > index.html

type nul > css\variables.css
type nul > css\layout.css
type nul > css\components.css

type nul > js\core\event-bus.js
type nul > js\core\storage.js
type nul > js\core\state.js

type nul > js\entities\provider.js
type nul > js\entities\agent.js
type nul > js\entities\role.js
type nul > js\entities\message.js
type nul > js\entities\checkpoint.js

type nul > js\adapters\openai-adapter.js

type nul > js\strategies\routing-strategy.js
type nul > js\strategies\limit-strategy.js

type nul > js\engine\orchestrator.js

type nul > js\ui\header-view.js
type nul > js\ui\chat-view.js
type nul > js\ui\sidebar-view.js
type nul > js\ui\modals-view.js

type nul > js\main.js

echo.
echo Готово! Все папки и файлы успешно созданы.
pause
