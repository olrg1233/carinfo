const fs = require('fs');
const path = require('path');

// Шлях до твоєї бази
const DB_PATH = './data/json/all.json';
const OUTPUT_PATH = './data/json/all-with-photos.json';

// Кеш для фото (щоб не шукати двічі одну модель)
const photoCache = new Map();

// Throttler для API
let lastReqAt = 0;
async function apiFetch(url) {
  const wait = Math.max(0, 300 - (Date.now() - lastReqAt));
  if (wait) await new Promise(r => setTimeout(r, wait));
  lastReqAt = Date.now();
  
  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (res.status === 429 || res.status === 503) {
      console.log('  ⚠️ Rate limit, чекаю 2 сек...');
      await new Promise(r => setTimeout(r, 2000));
      return apiFetch(url);
    }
    return res.ok ? res : null;
  } catch (err) {
    console.error('  ❌ Помилка мережі:', err.message);
    return null;
  }
}

// Перевірка, що стаття про авто
function articleLooksLikeCar(page) {
  if (!page) return false;
  const title = page.title || '';
  if (/\(disambiguation\)/i.test(title)) return false;
  if (/\((band|musician|singer|group|album|film|novel|footballer)\)/i.test(title)) return false;
  
  const CAR_HINT = /\b(car|cars|automobile|vehicle|roadster|coup[eé]|convertible|sedan|sports car|engine|manufactured|produced)\b/i;
  const NON_CAR = /\b(band|music|album|singer|film|movie|novel|football|basketball)\b/i;
  
  const hay = `${title}. ${page.extract || ''}`;
  if (!CAR_HINT.test(hay)) return false;
  if (NON_CAR.test(hay) && !CAR_HINT.test(page.extract || '')) return false;
  return true;
}

// Пошук фото для моделі
async function findPhotoForModel(make, model, year) {
  const cacheKey = `${make}|${model}`.toLowerCase();
  if (photoCache.has(cacheKey)) return photoCache.get(cacheKey);

  const queries = [];
  if (year) queries.push(`"${make} ${model}" ${year}`);
  queries.push(`"${make} ${model}" car`);
  queries.push(`${make} ${model} automobile`);

  for (const q of queries) {
    const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrnamespace=0&gsrsearch=${encodeURIComponent(q)}&gsrlimit=5&prop=pageimages|extracts&piprop=thumbnail|name&pithumbsize=720&exintro&explaintext&redirects=1&format=json&origin=*`;
    const res = await apiFetch(url);
    if (!res) continue;

    try {
      const data = await res.json();
      const pages = Object.values(data?.query?.pages || {});
      
      // Шукаємо статтю про авто з фото
      const withPhoto = pages.find(p => 
        articleLooksLikeCar(p) && 
        p?.thumbnail?.source &&
        !p.pageimage?.toLowerCase().includes('logo')
      );
      
      if (withPhoto) {
        console.log(`  ✅ Знайдено: ${withPhoto.title} → ${withPhoto.thumbnail.source}`);
        photoCache.set(cacheKey, withPhoto.thumbnail.source);
        return withPhoto.thumbnail.source;
      }
    } catch (err) {
      console.error('  ❌ Помилка парсингу:', err.message);
    }
  }

  console.log(`  ⚠️ Фото не знайдено для ${make} ${model}`);
  photoCache.set(cacheKey, null);
  return null;
}

// Основна функція
async function buildPhotoDatabase() {
  console.log('📖 Завантажую базу даних...');
  const rawData = fs.readFileSync(DB_PATH, 'utf-8');
  const data = JSON.parse(rawData);

  console.log('🔍 Починаю пошук фото...\n');
  let totalModels = 0;
  let photosFound = 0;

  // Проходимо по всій структурі
  const processItem = async (item) => {
    if (Array.isArray(item.makes)) {
      for (const makeObj of item.makes) {
        const makeName = makeObj.name || '';
        for (const modelObj of makeObj.models || []) {
          const modelName = modelObj.name || '';
          for (const genObj of modelObj.generations || []) {
            const genName = genObj.name || '';
            const yearStart = genObj.yearStart || modelObj.yearStart || '';
            
            totalModels++;
            console.log(`[${totalModels}] ${makeName} ${modelName} (${genName})`);
            
            // Шукаємо фото
            const photoUrl = await findPhotoForModel(makeName, modelName, yearStart);
            
            // Додаємо фото до покоління
            if (photoUrl) {
              genObj.image = photoUrl;
              photosFound++;
            } else {
              genObj.image = null;
            }

            // Зберігаємо прогрес кожні 10 моделей
            if (totalModels % 10 === 0) {
              fs.writeFileSync(OUTPUT_PATH, JSON.stringify(data, null, 2));
              console.log(`  💾 Прогрес збережено (${photosFound}/${totalModels})\n`);
            }
          }
        }
      }
    }
  };

  if (Array.isArray(data)) {
    for (const item of data) {
      await processItem(item);
    }
  } else {
    await processItem(data);
  }

  // Фінальне збереження
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(data, null, 2));
  console.log(`\n✅ Готово! Знайдено фото: ${photosFound}/${totalModels}`);
  console.log(`📁 Результат збережено в: ${OUTPUT_PATH}`);
}

// Запуск
buildPhotoDatabase().catch(err => {
  console.error('❌ Критична помилка:', err);
  process.exit(1);
});
