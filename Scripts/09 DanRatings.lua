-- The scanner publishes only chart keys and integer hundredths of a DP.
-- Read once at theme startup. Never execute generated files as Lua.
DanRatings = {}
local scores = {}
local names = {
    "1st Dan", "2nd Dan", "3rd Dan", "4th Dan", "5th Dan",
    "6th Dan", "7th Dan", "8th Dan", "9th Dan", "10th Dan",
    "Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta", "Iota", "Kappa"
}

local function loadIndex()
    local path = THEME:GetCurrentThemeDirectory() .. "DanScanner/data/mixed-rc.tsv"
    if not FILEMAN:DoesFileExist(path) then return end
    local f = RageFileUtil.CreateRageFile()
    local data
    if f:Open(path, 1) then
        data = f:Read()
        f:Close()
    end
    f:destroy()
    if not data or not data:match("^# Mixed RC 1x v1\r?\n") then return end
    for line in data:gmatch("[^\r\n]+") do
        local key, value = line:match("^([%w_%-]+)\t(%-?%d+)$")
        if key and #value <= 6 then scores[key] = tonumber(value) end
    end
end
loadIndex()

function DanRatings.get(steps)
    if not steps then return nil end
    local kind = tostring(steps:GetStepsType()):lower():gsub("_", "-")
    if kind == "stepstype-dance-single" or kind == "dance-single" then
        return scores[steps:GetChartKey()]
    end
end

function DanRatings.folder(dp)
    if not dp then return "Unrated" end
    local level = math.floor(dp / 100)
    if level < 1 then return "Below 1st Dan" end
    return names[level] or (level .. " Dan")
end

-- Five equal subdivisions per integer band, in the order --, -, mid, +, ++.
function DanRatings.frame(dp)
    if dp and dp >= 100 and dp < 2100 then
        return math.floor((dp - 100) / 20)
    end
end
