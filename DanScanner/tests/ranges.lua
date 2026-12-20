-- Run from the theme root using Lua 5.3+.
local index = "# Mixed RC 1x v1\nA\t199\nB\t200\nC\t100\nD\t135\nE\t1199\nF\t1099\nG\t1100\nH\t99\nI\t0\n"
THEME = { GetCurrentThemeDirectory = function() return "/Themes/Rebirth Mod/" end }
FILEMAN = { DoesFileExist = function(_, path)
    assert(path == "/Themes/Rebirth Mod/DanScanner/data/mixed-rc.tsv")
    return index ~= nil
end }
local function noop() end
RageFileUtil = { CreateRageFile = function()
    return { Open = function(_,_,mode) return mode == 1 end, Read = function() return index end,
             Close = noop, destroy = noop }
end }
FILTERMAN = {AnyActiveFilter = function() return false end}
TAGMAN = {get_data = function() return {playerTags = {}} end}
SCOREMAN = {GetScoresByKey = noop}
MESSAGEMAN = {Broadcast = noop}
ms = { SkillSets = {1,2,3,4,5,6,7,8} }
function GetTimeSinceStart() return 0 end
local function read(path)
    local f = assert(io.open(path))
    local s = f:read("*a")
    f:close()
    return s
end
local util = read('Scripts/98 util.lua')
for _,name in ipairs({'tableconcat','tablesplit','findKeyOf'}) do
    assert(load(util:match('function '..name..'.-\nend')))()
end
local base = "BGAnimations/ScreenSelectMusic decorations/"
assert(loadfile(base.."generalPages/general.lua"))
assert(loadfile(base.."wheel.lua"))
dofile("Scripts/09 DanRatings.lua")
dofile("Scripts/10 WheelDataManager.lua")
local wheel = assert(load(read("Scripts/11 Wheel.lua").."\nreturn Wheel.mt"))()
local w = setmetatable({},{__index = wheel})
GAMESTATE = {
    SetCurrentSteps = function(self, _, chart) self.steps = chart end,
    SetCurrentSong = function(self, song) self.song = song end,
    SetPreferredSong = noop, SetLastSongGroup = noop
}
local function song(name, keys)
    local charts = {}
    for k in keys:gmatch(".") do
        table.insert(charts, {
            GetChartKey = function() return k end,
            GetStepsType = function() return "StepsType_Dance_Single" end,
            GetMSD = function(_, rate, skill)
                assert(rate == 1 and type(skill) == "number")
                return 20 + skill + k:byte()/100
            end,
        })
    end
    local function meta() return name end
    local function all() return charts end
    return {GetSongDir = meta, GetDisplayMainTitle = meta, GetDisplaySubTitle = meta,
        GetGroupName = meta, GetAllSteps = all, GetChartsMatchingFilter = all,
        GetOrTryAtLeastToGetSimfileAuthor = meta, GetDisplayArtist = meta}
end
local d = WHEELDATA
local a,b = song("Pack A", "ABCEX"), song("Pack B", "DFGHI")
d.AllSongs = {a,b}
local function sort(mode)
    assert(d:SetCurrentSort(mode))
    d:UpdateFilteredSonglist()
end
sort("Dan Ranges")
assert(table.concat(d.AllFolders,",")=="Below 1st Dan,1st Dan,2nd Dan,10th Dan,Alpha,Unrated")
local function keys(group)
    local s = ""
    for _,row in ipairs(d:GetSongsInFolder(group)) do s = s .. row.rangeChart:GetChartKey() end
    return s
end
assert(keys("1st Dan")=="CDA" and d:GetFolderCount("1st Dan")==3)
assert(keys("2nd Dan")=="B" and keys("Alpha")=="GE" and keys("Unrated")=="X")
assert(DanRatings.frame(100)==0 and DanRatings.frame(199)==4 and DanRatings.frame(200)==5)
assert(DanRatings.frame(1100)==50 and DanRatings.frame(2099)==99 and not DanRatings.frame(nil))
for _,key in ipairs({"A","C","B","E","X"}) do
    assert(w:findSong(key,nil,a))
    w:updateGlobalsFromCurrentItem()
    assert(GAMESTATE.song==a and GAMESTATE.steps:GetChartKey()==key)
end
d.ActiveFilter.metadata.ChartKey = "d"
sort("Dan Ranges")
assert(#d.AllFolders==1 and keys("1st Dan")=="D")
d.ActiveFilter.metadata.ChartKey = ""
sort("MSD Ranges")
assert(keys("21.00 - 21.99 MSD")=="ABCDEFGHIX")
sort("Stream MSD Ranges")
assert(keys("22.00 - 22.99 MSD")=="ABCDEFGHIX")
index = nil
dofile("Scripts/09 DanRatings.lua")
sort("Dan Ranges")
assert(#d.AllFolders==1 and d:GetFolderCount("Unrated")==10)
print("PASS: DP bands, badge states, exact selection, filters, MSD and missing index")

-- Build the real General tab with lightweight actors, then exercise its Set hooks.
index = "# Mixed RC 1x v1\nA\t199\nG\t1100\n"
dofile("Scripts/09 DanRatings.lua")
Def = setmetatable({}, {__index=function() return function(actor) return actor end end})
function LoadFont() return setmetatable({}, {__concat = function(_, actor) return actor end}) end
UIElements = { SpriteButton = LoadFont }
function Var(k) if k=="LoadingScreen" then return "ScreenSelectMusic" end return {} end
function THEME:GetString(_,name) return name end
function THEME:GetPathG(_,name) return name end
function isOver() return false end
function registerActorToColorConfigElement() end
ms.SkillSetsTranslatedByName = setmetatable({}, {__index=function(_,s) return s end})
local function actor()
    return setmetatable({
        xy=function(self,x,y) self.cx=x self.cy=y end,
        y=function(self,y) self.cy=y end,
        zoomto=function(self,w,h) self.h=h end,
        setstate=function(self,f) self.frame=f end,
        visible=function(self,v) self.shown=v end,
        settext=function(self,t) self.text=t end,
    }, {__index=function() return noop end})
end
for _,size in ipairs({{1920,1080},{1280,720},{1024,768}}) do
    SCREEN_WIDTH, SCREEN_HEIGHT=size[1],size[2]
    local tab=dofile(base.."generalPages/general.lua")
    local parts={}
    for _,def in ipairs(tab) do
        if def.Name then parts[def.Name]=def end
    end
    local badge, cd, top, label = actor(), actor(), actor(), actor()
    for key,obj in pairs({DanBadge=badge,CDTitle=cd,DanPoints=label}) do
        parts[key].InitCommand(obj)
    end
    a.HasCDTitle=function()return false end
    local function show(steps)
        local params={steps=steps, song=a}
        for key,obj in pairs({DanBadge=badge,CDTitle=cd,TopSkillsets=top,DanPoints=label}) do
            parts[key].SetCommand(obj,params)
        end
    end
    show(a:GetAllSteps()[1])
    assert(badge.shown and badge.frame==4 and label.text=="1.99 DP")
    assert(badge.cx==cd.cx and badge.cy+badge.h/2 < cd.cy-cd.h/2)
    assert(top.cy+169/1080*SCREEN_HEIGHT > cd.cy+cd.h/2)
    show(a:GetAllSteps()[5])
    assert(not badge.shown and cd.cy==badge.cy and top.cy==0 and label.text=="")
end
print("PASS: badge, charter, skillset positions and unrated fallback at three resolutions")
