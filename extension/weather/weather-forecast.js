// ============================================================
// 天气预报扩展 (Weather Forecast Extension)
// 基于 Open-Meteo 免费 API，无需 API Key
// 版本: 1.2.2 — 说明按钮改为打开 http://114.55.64.11/weather-preview.html
// 适用于 TurboWarp / Scratch 3.0
// ============================================================

(function (Scratch) {
  'use strict';

  if (!Scratch.extensions.unsandboxed) {
    throw new Error('天气预报扩展需要在非沙盒模式下运行，请在加载扩展时取消勾选"在沙盒中运行"。');
  }

  // ---- 常量 ----
  const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
  const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

  // WMO 天气代码描述映射（中文）
  const WMO_DESCRIPTIONS = {
    0: '晴',
    1: '大部晴',
    2: '局部多云',
    3: '阴',
    45: '雾',
    48: '冻雾',
    51: '小毛毛雨',
    53: '中毛毛雨',
    55: '大毛毛雨',
    56: '冻毛毛雨(小)',
    57: '冻毛毛雨(大)',
    61: '小雨',
    63: '中雨',
    65: '大雨',
    66: '冻雨(小)',
    67: '冻雨(大)',
    71: '小雪',
    73: '中雪',
    75: '大雪',
    77: '雪粒',
    80: '阵雨(小)',
    81: '阵雨(中)',
    82: '阵雨(大)',
    85: '阵雪(小)',
    86: '阵雪(大)',
    95: '雷暴',
    96: '雷暴伴小冰雹',
    99: '雷暴伴大冰雹'
  };

  // ---- 地址解析 ----

  /**
   * 解析 XX省XX市XX区XX镇 格式的层级地址
   * @param {string} address 完整地址字符串
   * @returns {{ province: string, city: string, district: string, town: string, parts: string[] }}
   */
  function parseAddress(address) {
    const parts = [];
    const raw = address.trim();
    const result = { province: '', city: '', district: '', town: '', parts: [] };

    // 按省/市/区/镇/县/乡 拆分
    const regex = /([^省市县区乡镇]+[省市县区乡镇])/g;
    let match;
    while ((match = regex.exec(raw)) !== null) {
      parts.push(match[1]);
    }

    // 如果拆分不到，尝试按特定关键字拆分
    if (parts.length === 0) {
      // 直接按常见后缀分段
      const keywords = ['省', '市', '区', '县', '镇', '乡', '街道'];
      let remaining = raw;
      for (const kw of keywords) {
        const idx = remaining.indexOf(kw);
        if (idx !== -1) {
          parts.push(remaining.slice(0, idx + kw.length));
          remaining = remaining.slice(idx + kw.length);
        }
      }
      if (remaining) parts.push(remaining);
    }

    for (const p of parts) {
      if (p.endsWith('省') && !result.province) result.province = p;
      else if (p.endsWith('市') && !result.city) result.city = p;
      else if ((p.endsWith('区') || p.endsWith('县')) && !result.district) result.district = p;
      else if ((p.endsWith('镇') || p.endsWith('乡') || p.endsWith('街道')) && !result.town) result.town = p;
    }

    result.parts = parts;
    return result;
  }

  /**
   * 从地址层级中生成查询候选列表（从具体到粗略逐级回退）
   * 例: 浙江省舟山市定海区白泉镇 → ["白泉镇", "定海区白泉镇", "舟山市定海区", "舟山市", "浙江省舟山市", "舟山", "定海"]
   */
  function buildQueryCandidates(address) {
    const parsed = parseAddress(address);
    const candidates = [];

    // 候选1: 完整地址
    if (address.trim()) candidates.push(address.trim());

    // 候选2: 最具体的级别
    if (parsed.town) candidates.push(parsed.town);

    // 候选3: 区 + 镇
    if (parsed.district && parsed.town) {
      candidates.push(parsed.district + parsed.town);
    }
    // 候选4: 市 + 区
    if (parsed.city && parsed.district) {
      candidates.push(parsed.city + parsed.district);
    }

    // 候选5: 区名（去后缀）
    if (parsed.district) {
      const districtName = parsed.district.replace(/[区县]$/, '');
      if (districtName) candidates.push(districtName);
    }

    // 候选6: 市名（去后缀）
    if (parsed.city) {
      const cityName = parsed.city.replace(/市$/, '');
      if (cityName) candidates.push(cityName);
      candidates.push(parsed.city); // 带后缀也试
    }

    // 候选7: 省 + 市
    if (parsed.province && parsed.city) {
      candidates.push(parsed.province + parsed.city);
    }

    // 候选8: 镇名（去后缀）
    if (parsed.town) {
      const townName = parsed.town.replace(/[镇乡街道]$/, '');
      if (townName) candidates.push(townName);
    }

    // 候选9: 组合 市+区+镇
    if (parsed.city && parsed.district && parsed.town) {
      candidates.push(parsed.city + parsed.district + parsed.town);
    }

    // 去重，保持顺序
    const seen = new Set();
    return candidates.filter(function(c) { var k = c.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
  }

  // ---- 地理编码 ----

  /**
   * 单次地理编码查询
   * @param {string} name 地名
   * @param {number} count 返回数量
   * @returns {Promise<Array|null>}
   */
  async function geocodeOnce(name, count) {
    count = count || 3;
    var url = GEOCODING_URL + '?name=' + encodeURIComponent(name) + '&count=' + count + '&language=zh&format=json';
    var res = await Scratch.fetch(url);
    if (!res.ok) return null;
    var data = await res.json();
    return (data.results && data.results.length > 0) ? data.results : null;
  }

  /**
   * 智能地理编码 — 按地址层级逐级回退
   * @param {string} address 完整地址（支持 XX省XX市XX区XX镇 格式）
   * @returns {Promise<{latitude: number, longitude: number, name: string, country: string, queryUsed: string}|null>}
   */
  async function geocodeSmart(address) {
    if (!address || !address.trim()) return null;

    var candidates = buildQueryCandidates(address);

    for (var i = 0; i < candidates.length; i++) {
      var query = candidates[i];
      try {
        var results = await geocodeOnce(query, 3);
        if (results && results.length > 0) {
          // 优先选名称匹配度最高的
          var best = results[0];
          // 计算匹配分数: admin1 级别匹配加分
          for (var j = 0; j < results.length; j++) {
            var r = results[j];
            // 如果 admin1（省）或 country 包含"中国"，优先选
            if (r.country === '中国' || r.admin1 === '中国') {
              best = r;
              break;
            }
          }
          // 优先级: country=中国 > 有 admin1 > 默认第一个
          for (var k = 0; k < results.length; k++) {
            if (results[k].country === '中国') {
              best = results[k];
              break;
            }
          }
          return {
            latitude: best.latitude,
            longitude: best.longitude,
            name: best.name,
            country: best.country || '',
            queryUsed: query
          };
        }
      } catch (e) {
        // 继续下一个候选
      }
    }

    return null;
  }

  /**
   * 构建天气查询 URL
   */
  function buildForecastUrl(lat, lon, options) {
    var params = new URLSearchParams();
    params.set('latitude', String(lat));
    params.set('longitude', String(lon));

    var currentFields = [
      'temperature_2m',
      'relative_humidity_2m',
      'apparent_temperature',
      'is_day',
      'precipitation',
      'weather_code',
      'cloud_cover',
      'pressure_msl',
      'wind_speed_10m',
      'wind_direction_10m'
    ];
    params.set('current', currentFields.join(','));

    // 逐小时字段
    if (options.hourly !== false) {
      var hourlyFields = [
        'temperature_2m',
        'weather_code',
        'precipitation_probability',
        'wind_speed_10m'
      ];
      params.set('hourly', hourlyFields.join(','));
    }

    // 逐日字段
    if (options.daily !== false) {
      var dailyFields = [
        'weather_code',
        'temperature_2m_max',
        'temperature_2m_min',
        'sunrise',
        'sunset',
        'precipitation_sum',
        'wind_speed_10m_max'
      ];
      params.set('daily', dailyFields.join(','));
    }

    // forecast_days: daily 优先用用户天数，仅 hourly 时限制 1 天
    if (options.daily !== false) {
      var days = parseInt(options.days, 10);
      params.set('forecast_days', isNaN(days) || days < 1 ? '7' : String(Math.min(days, 16)));
    } else if (options.hourly !== false) {
      params.set('forecast_days', '1');
    }

    // timezone 始终设为 auto（确保本地时间）
    params.set('timezone', 'auto');

    return FORECAST_URL + '?' + params.toString();
  }

  /**
   * 获取天气数据
   */
  async function fetchWeather(lat, lon, options) {
    var url = buildForecastUrl(lat, lon, options);
    var res = await Scratch.fetch(url);
    if (!res.ok) throw new Error('天气请求失败: ' + res.status);
    return await res.json();
  }

  // ---- 扩展类 ----
  var WeatherForecast = (function () {
    function WeatherForecast() {
      this._lastJson = '';
      // 便捷积木缓存：避免同一帧内重复请求
      this._quickCache = { address: '', data: null, time: 0 };
    }

    WeatherForecast.prototype.cleanup = function () {
      this._lastJson = '';
      this._quickCache = { address: '', data: null, time: 0 };
    };

    /**
     * 打开使用说明页面
     */
    WeatherForecast.prototype.openHelp = function () {
      var url = 'http://114.55.64.11/weather-preview.html';
      if (Scratch.openWindow) {
        try { Scratch.openWindow(url); return; } catch (e) {}
      }
      var w = window.open(url, '_blank');
      if (w) { w.focus(); return; }
      alert('[使用说明] 请手动打开:\n' + url);
    };

    WeatherForecast.prototype.getInfo = function () {
      return {
        id: 'weatherforecast',
        name: '天气预报',
        color1: '#3498db',
        color2: '#2980b9',
        color3: '#1a5276',
        blocks: [
          // --- 说明按钮 ---
          {
            opcode: 'openHelp',
            blockType: Scratch.BlockType.BUTTON,
            text: '📖 使用说明',
            func: 'openHelp'
          },
          '---',
          // --- 核心积木：层级地址格式 ---
          {
            opcode: 'getWeatherByAddress',
            blockType: Scratch.BlockType.REPORTER,
            text: '获取 [ADDRESS] 的天气 JSON [DAYS] 天预报',
            arguments: {
              ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' },
              DAYS: { type: Scratch.ArgumentType.NUMBER, defaultValue: 7 }
            }
          },
          {
            opcode: 'getWeatherByFullAddress',
            blockType: Scratch.BlockType.REPORTER,
            text: '省 [PROV] 市 [CITY] 区 [DIST] 镇 [TOWN] 天气 JSON [DAYS] 天',
            arguments: {
              PROV: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省' },
              CITY: { type: Scratch.ArgumentType.STRING, defaultValue: '舟山市' },
              DIST: { type: Scratch.ArgumentType.STRING, defaultValue: '' },
              TOWN: { type: Scratch.ArgumentType.STRING, defaultValue: '' },
              DAYS: { type: Scratch.ArgumentType.NUMBER, defaultValue: 7 }
            }
          },
          {
            opcode: 'getWeatherByCoords',
            blockType: Scratch.BlockType.REPORTER,
            text: '获取经度 [LON] 纬度 [LAT] 的天气 JSON [DAYS] 天预报',
            arguments: {
              LON: { type: Scratch.ArgumentType.NUMBER, defaultValue: 122.21 },
              LAT: { type: Scratch.ArgumentType.NUMBER, defaultValue: 30.02 },
              DAYS: { type: Scratch.ArgumentType.NUMBER, defaultValue: 7 }
            }
          },
          {
            opcode: 'getCurrentWeatherByAddress',
            blockType: Scratch.BlockType.REPORTER,
            text: '获取 [ADDRESS] 的实时天气 JSON',
            arguments: {
              ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' }
            }
          },
          '---',
          // --- 解析辅助块 ---
          {
            opcode: 'parseField',
            blockType: Scratch.BlockType.REPORTER,
            text: '从天气 JSON [JSON] 中提取 [FIELD]',
            arguments: {
              JSON: { type: Scratch.ArgumentType.STRING, defaultValue: '' },
              FIELD: {
                type: Scratch.ArgumentType.STRING,
                menu: 'parseFields'
              }
            }
          },
          {
            opcode: 'parseForecastDay',
            blockType: Scratch.BlockType.REPORTER,
            text: '从天气 JSON [JSON] 中提取第 [INDEX] 天预报',
            arguments: {
              JSON: { type: Scratch.ArgumentType.STRING, defaultValue: '' },
              INDEX: { type: Scratch.ArgumentType.NUMBER, defaultValue: 0 }
            }
          },
          {
            opcode: 'parseHourly',
            blockType: Scratch.BlockType.REPORTER,
            text: '从天气 JSON [JSON] 中提取第 [INDEX] 小时预报',
            arguments: {
              JSON: { type: Scratch.ArgumentType.STRING, defaultValue: '' },
              INDEX: { type: Scratch.ArgumentType.NUMBER, defaultValue: 0 }
            }
          },
          {
            opcode: 'parseAddressInfo',
            blockType: Scratch.BlockType.REPORTER,
            text: '从天气 JSON [JSON] 获取匹配地址信息',
            arguments: {
              JSON: { type: Scratch.ArgumentType.STRING, defaultValue: '' }
            }
          },
          '---',
          // --- 便捷报告块 ---
          {
            opcode: 'getTempByAddress',
            blockType: Scratch.BlockType.REPORTER,
            text: '[ADDRESS] 当前温度',
            arguments: {
              ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' }
            }
          },
          {
            opcode: 'getDescByAddress',
            blockType: Scratch.BlockType.REPORTER,
            text: '[ADDRESS] 当前天气描述',
            arguments: {
              ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' }
            }
          },
          {
            opcode: 'getWmoDesc',
            blockType: Scratch.BlockType.REPORTER,
            text: '天气代码 [CODE] 的描述',
            arguments: {
              CODE: { type: Scratch.ArgumentType.NUMBER, defaultValue: 0 }
            }
          },
          '---',
          // --- 单项便捷查询积木（共享缓存，高效） ---
          {
            opcode: 'getFeelsLike',
            blockType: Scratch.BlockType.REPORTER,
            text: '[ADDRESS] 当前体感温度',
            arguments: { ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' } }
          },
          {
            opcode: 'getHumidity',
            blockType: Scratch.BlockType.REPORTER,
            text: '[ADDRESS] 当前湿度%',
            arguments: { ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' } }
          },
          {
            opcode: 'getWindSpeed',
            blockType: Scratch.BlockType.REPORTER,
            text: '[ADDRESS] 当前风速 km/h',
            arguments: { ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' } }
          },
          {
            opcode: 'getWindDirection',
            blockType: Scratch.BlockType.REPORTER,
            text: '[ADDRESS] 当前风向',
            arguments: { ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' } }
          },
          {
            opcode: 'getPressure',
            blockType: Scratch.BlockType.REPORTER,
            text: '[ADDRESS] 当前气压 hPa',
            arguments: { ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' } }
          },
          {
            opcode: 'getCloudCover',
            blockType: Scratch.BlockType.REPORTER,
            text: '[ADDRESS] 当前云量%',
            arguments: { ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' } }
          },
          {
            opcode: 'getPrecipitation',
            blockType: Scratch.BlockType.REPORTER,
            text: '[ADDRESS] 当前降水量 mm',
            arguments: { ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' } }
          },
          {
            opcode: 'getIsDay',
            blockType: Scratch.BlockType.REPORTER,
            text: '[ADDRESS] 当前是否白天',
            arguments: { ADDRESS: { type: Scratch.ArgumentType.STRING, defaultValue: '浙江省舟山市' } }
          }
        ],
        menus: {
          parseFields: {
            acceptReporters: true,
            items: [
              { text: '当前温度', value: 'current_temp' },
              { text: '体感温度', value: 'current_feels' },
              { text: '湿度', value: 'current_humidity' },
              { text: '天气描述', value: 'current_desc' },
              { text: '风速', value: 'current_wind' },
              { text: '风向', value: 'current_wind_dir' },
              { text: '气压', value: 'current_pressure' },
              { text: '降水量', value: 'current_precip' },
              { text: '云量', value: 'current_cloud' },
              { text: '是否白天', value: 'current_is_day' }
            ]
          }
        }
      };
    };

    // ===== 核心块：层级地址格式 =====

    /**
     * 按完整地址获取天气（XX省XX市XX区XX镇）
     * 内置地址解析 + 逐级回退查询
     */
    WeatherForecast.prototype.getWeatherByAddress = async function (args) {
      var address = String(args.ADDRESS || '').trim();
      var days = parseInt(args.DAYS, 10) || 7;
      if (!address) return JSON.stringify({ error: '地址不能为空' });

      try {
        var parsed = parseAddress(address);
        var geo = await geocodeSmart(address);

        if (!geo) {
          return JSON.stringify({
            error: '未找到该地址的天气数据',
            address: address,
            parsed: { province: parsed.province, city: parsed.city, district: parsed.district, town: parsed.town },
            candidates_tried: buildQueryCandidates(address)
          });
        }

        var data = await fetchWeather(geo.latitude, geo.longitude, { days: days });
        data.address = {
          input: address,
          province: parsed.province || '',
          city: parsed.city || '',
          district: parsed.district || '',
          town: parsed.town || ''
        };
        data.geocoding = {
          name: geo.name,
          country: geo.country,
          latitude: geo.latitude,
          longitude: geo.longitude,
          query_matched: geo.queryUsed
        };
        this._lastJson = JSON.stringify(data);
        return this._lastJson;
      } catch (e) {
        return JSON.stringify({ error: e.message, address: address });
      }
    };

    /**
     * 分字段输入省市区镇
     */
    WeatherForecast.prototype.getWeatherByFullAddress = async function (args) {
      var prov = String(args.PROV || '').trim();
      var city = String(args.CITY || '').trim();
      var dist = String(args.DIST || '').trim();
      var town = String(args.TOWN || '').trim();
      var days = parseInt(args.DAYS, 10) || 7;

      // 拼接完整地址
      var full = prov + city + dist + town;
      if (!full) return JSON.stringify({ error: '至少需要填写省或市' });

      try {
        var parsed = parseAddress(full);
        var geo = await geocodeSmart(full);

        if (!geo) {
          return JSON.stringify({
            error: '未找到该地址的天气数据',
            address: full,
            parsed: { province: parsed.province, city: parsed.city, district: parsed.district, town: parsed.town }
          });
        }

        var data = await fetchWeather(geo.latitude, geo.longitude, { days: days });
        data.address = {
          input: full,
          province: prov,
          city: city,
          district: dist,
          town: town
        };
        data.geocoding = {
          name: geo.name,
          country: geo.country,
          latitude: geo.latitude,
          longitude: geo.longitude,
          query_matched: geo.queryUsed
        };
        this._lastJson = JSON.stringify(data);
        return this._lastJson;
      } catch (e) {
        return JSON.stringify({ error: e.message, address: full });
      }
    };

    /**
     * 按经纬度获取天气
     */
    WeatherForecast.prototype.getWeatherByCoords = async function (args) {
      var lat = parseFloat(args.LAT);
      var lon = parseFloat(args.LON);
      var days = parseInt(args.DAYS, 10) || 7;
      if (isNaN(lat) || isNaN(lon)) return JSON.stringify({ error: '经纬度无效' });

      try {
        var data = await fetchWeather(lat, lon, { days: days });
        data.geocoding = { latitude: lat, longitude: lon };
        this._lastJson = JSON.stringify(data);
        return this._lastJson;
      } catch (e) {
        return JSON.stringify({ error: e.message });
      }
    };

    /**
     * 按地址获取实时天气（仅当前）
     */
    WeatherForecast.prototype.getCurrentWeatherByAddress = async function (args) {
      var address = String(args.ADDRESS || '').trim();
      if (!address) return JSON.stringify({ error: '地址不能为空' });

      try {
        var parsed = parseAddress(address);
        var geo = await geocodeSmart(address);
        if (!geo) return JSON.stringify({ error: '未找到: ' + address, parsed: parsed });

        var data = await fetchWeather(geo.latitude, geo.longitude, { hourly: false, daily: false });
        data.address = { input: address, province: parsed.province, city: parsed.city, district: parsed.district, town: parsed.town };
        data.geocoding = { name: geo.name, country: geo.country, latitude: geo.latitude, longitude: geo.longitude, query_matched: geo.queryUsed };
        return JSON.stringify(data);
      } catch (e) {
        return JSON.stringify({ error: e.message });
      }
    };

    // ===== 解析辅助块 =====

    WeatherForecast.prototype.parseField = function (args) {
      try {
        var data = JSON.parse(args.JSON);
        var current = data.current || {};
        var field = args.FIELD;

        switch (field) {
          case 'current_temp': return current.temperature_2m != null ? String(current.temperature_2m) : '';
          case 'current_feels': return current.apparent_temperature != null ? String(current.apparent_temperature) : '';
          case 'current_humidity': return current.relative_humidity_2m != null ? String(current.relative_humidity_2m) : '';
          case 'current_desc':
            if (current.weather_code == null) return '';
            return WMO_DESCRIPTIONS[current.weather_code] || '未知(' + current.weather_code + ')';
          case 'current_wind': return current.wind_speed_10m != null ? String(current.wind_speed_10m) : '';
          case 'current_wind_dir': return current.wind_direction_10m != null ? String(current.wind_direction_10m) : '';
          case 'current_pressure': return current.pressure_msl != null ? String(current.pressure_msl) : '';
          case 'current_precip': return current.precipitation != null ? String(current.precipitation) : '';
          case 'current_cloud': return current.cloud_cover != null ? String(current.cloud_cover) : '';
          case 'current_is_day': return current.is_day === 1 ? '白天' : '夜晚';
          default: return '未知字段';
        }
      } catch (e) {
        return '解析错误: ' + e.message;
      }
    };

    WeatherForecast.prototype.parseForecastDay = function (args) {
      try {
        var data = JSON.parse(args.JSON);
        var daily = data.daily;
        if (!daily) return '无每日预报数据';

        var idx = parseInt(args.INDEX, 10);
        if (idx < 0 || idx >= (daily.time && daily.time.length || 0)) return '索引超出范围';

        return JSON.stringify({
          date: daily.time[idx],
          weather_code: daily.weather_code[idx],
          weather_desc: WMO_DESCRIPTIONS[daily.weather_code[idx]] || '未知(' + daily.weather_code[idx] + ')',
          temp_max: daily.temperature_2m_max[idx],
          temp_min: daily.temperature_2m_min[idx],
          sunrise: daily.sunrise[idx],
          sunset: daily.sunset[idx],
          precipitation_sum: daily.precipitation_sum[idx],
          wind_speed_max: daily.wind_speed_10m_max[idx]
        });
      } catch (e) {
        return '解析错误: ' + e.message;
      }
    };

    WeatherForecast.prototype.parseHourly = function (args) {
      try {
        var data = JSON.parse(args.JSON);
        var hourly = data.hourly;
        if (!hourly) return '无逐小时预报数据';

        var idx = parseInt(args.INDEX, 10);
        if (idx < 0 || idx >= (hourly.time && hourly.time.length || 0)) return '索引超出范围';

        return JSON.stringify({
          time: hourly.time[idx],
          temperature: hourly.temperature_2m[idx],
          weather_code: hourly.weather_code[idx],
          weather_desc: WMO_DESCRIPTIONS[hourly.weather_code[idx]] || '未知(' + hourly.weather_code[idx] + ')',
          precip_probability: hourly.precipitation_probability ? hourly.precipitation_probability[idx] : null,
          wind_speed: hourly.wind_speed_10m[idx]
        });
      } catch (e) {
        return '解析错误: ' + e.message;
      }
    };

    /**
     * 提取地址解析信息
     */
    WeatherForecast.prototype.parseAddressInfo = function (args) {
      try {
        var data = JSON.parse(args.JSON);
        var addr = data.address;
        var geo = data.geocoding;
        if (!addr && !geo) return '无地址信息';
        return JSON.stringify({
          input: (addr && addr.input) || '',
          province: (addr && addr.province) || '',
          city: (addr && addr.city) || '',
          district: (addr && addr.district) || '',
          town: (addr && addr.town) || '',
          matched_name: (geo && geo.name) || '',
          matched_query: (geo && geo.query_matched) || '',
          latitude: (geo && geo.latitude) || 0,
          longitude: (geo && geo.longitude) || 0
        });
      } catch (e) {
        return '解析错误: ' + e.message;
      }
    };

    // ===== 便捷报告块（带缓存，避免重复API调用）=====

    /**
     * 通用便捷查询核心 — 缓存 5 秒内的同地址请求
     * @returns {Object|null} current 数据对象，或 null
     */
    WeatherForecast.prototype._getCurrentWeather = async function (address) {
      var now = Date.now();
      // 同地址 5 秒内直接用缓存
      if (this._quickCache.address === address && this._quickCache.data && (now - this._quickCache.time < 5000)) {
        return this._quickCache.data;
      }
      // 发起请求
      var geo = await geocodeSmart(address);
      if (!geo) {
        this._quickCache = { address: address, data: null, time: now };
        return null;
      }
      var url = FORECAST_URL + '?latitude=' + geo.latitude + '&longitude=' + geo.longitude +
        '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_direction_10m,pressure_msl,cloud_cover,precipitation,is_day,weather_code&timezone=auto';
      var res = await Scratch.fetch(url);
      if (!res.ok) {
        this._quickCache = { address: address, data: null, time: now };
        return null;
      }
      var raw = await res.json();
      var current = raw.current || {};
      // 存储 geocoding 信息以便后续使用
      current._geo_name = geo.name;
      this._quickCache = { address: address, data: current, time: now };
      return current;
    };

    /** 风向度数转为中文方位 */
    WeatherForecast.prototype._windDirToText = function (deg) {
      var dirs = ['北', '东北偏北', '东北', '东北偏东', '东', '东南偏东', '东南', '东南偏南', '南', '西南偏南', '西南', '西南偏西', '西', '西北偏西', '西北', '西北偏北'];
      return dirs[Math.round(deg / 22.5) % 16];
    };

    WeatherForecast.prototype.getTempByAddress = async function (args) {
      try {
        var addr = String(args.ADDRESS || '').trim();
        if (!addr) return '地址为空';
        var c = await this._getCurrentWeather(addr);
        if (!c) return '未找到: ' + addr;
        return c.temperature_2m != null ? String(c.temperature_2m) : '无数据';
      } catch (e) {
        return '错误: ' + e.message;
      }
    };

    WeatherForecast.prototype.getDescByAddress = async function (args) {
      try {
        var addr = String(args.ADDRESS || '').trim();
        if (!addr) return '地址为空';
        var c = await this._getCurrentWeather(addr);
        if (!c) return '未找到: ' + addr;
        if (c.weather_code == null) return '无数据';
        return WMO_DESCRIPTIONS[c.weather_code] || '未知(' + c.weather_code + ')';
      } catch (e) {
        return '错误: ' + e.message;
      }
    };

    WeatherForecast.prototype.getWmoDesc = function (args) {
      var code = parseInt(args.CODE, 10);
      return WMO_DESCRIPTIONS[code] || '未知代码: ' + code;
    };

    // ===== 单项便捷查询（共享缓存） =====

    WeatherForecast.prototype.getFeelsLike = async function (args) {
      try {
        var addr = String(args.ADDRESS || '').trim();
        if (!addr) return '地址为空';
        var c = await this._getCurrentWeather(addr);
        if (!c) return '未找到: ' + addr;
        return c.apparent_temperature != null ? String(c.apparent_temperature) : '无数据';
      } catch (e) { return '错误: ' + e.message; }
    };

    WeatherForecast.prototype.getHumidity = async function (args) {
      try {
        var addr = String(args.ADDRESS || '').trim();
        if (!addr) return '地址为空';
        var c = await this._getCurrentWeather(addr);
        if (!c) return '未找到: ' + addr;
        return c.relative_humidity_2m != null ? String(c.relative_humidity_2m) : '无数据';
      } catch (e) { return '错误: ' + e.message; }
    };

    WeatherForecast.prototype.getWindSpeed = async function (args) {
      try {
        var addr = String(args.ADDRESS || '').trim();
        if (!addr) return '地址为空';
        var c = await this._getCurrentWeather(addr);
        if (!c) return '未找到: ' + addr;
        return c.wind_speed_10m != null ? String(c.wind_speed_10m) : '无数据';
      } catch (e) { return '错误: ' + e.message; }
    };

    WeatherForecast.prototype.getWindDirection = async function (args) {
      try {
        var addr = String(args.ADDRESS || '').trim();
        if (!addr) return '地址为空';
        var c = await this._getCurrentWeather(addr);
        if (!c) return '未找到: ' + addr;
        if (c.wind_direction_10m == null) return '无数据';
        var deg = parseFloat(c.wind_direction_10m);
        return deg + '° ' + this._windDirToText(deg);
      } catch (e) { return '错误: ' + e.message; }
    };

    WeatherForecast.prototype.getPressure = async function (args) {
      try {
        var addr = String(args.ADDRESS || '').trim();
        if (!addr) return '地址为空';
        var c = await this._getCurrentWeather(addr);
        if (!c) return '未找到: ' + addr;
        return c.pressure_msl != null ? String(c.pressure_msl) : '无数据';
      } catch (e) { return '错误: ' + e.message; }
    };

    WeatherForecast.prototype.getCloudCover = async function (args) {
      try {
        var addr = String(args.ADDRESS || '').trim();
        if (!addr) return '地址为空';
        var c = await this._getCurrentWeather(addr);
        if (!c) return '未找到: ' + addr;
        return c.cloud_cover != null ? String(c.cloud_cover) : '无数据';
      } catch (e) { return '错误: ' + e.message; }
    };

    WeatherForecast.prototype.getPrecipitation = async function (args) {
      try {
        var addr = String(args.ADDRESS || '').trim();
        if (!addr) return '地址为空';
        var c = await this._getCurrentWeather(addr);
        if (!c) return '未找到: ' + addr;
        return c.precipitation != null ? String(c.precipitation) : '无数据';
      } catch (e) { return '错误: ' + e.message; }
    };

    WeatherForecast.prototype.getIsDay = async function (args) {
      try {
        var addr = String(args.ADDRESS || '').trim();
        if (!addr) return '地址为空';
        var c = await this._getCurrentWeather(addr);
        if (!c) return '未找到: ' + addr;
        if (c.is_day == null) return '无数据';
        return c.is_day === 1 ? '白天' : '夜晚';
      } catch (e) { return '错误: ' + e.message; }
    };

    return WeatherForecast;
  })();

  Scratch.extensions.register(new WeatherForecast());
})(Scratch);
