local t = Def.ActorFrame {Name = "GameplayOverlayDefaultFile"}

t[#t+1] = LoadActor("elements")
t[#t+1] = LoadActor("titlesplash")

t[#t+1] = LoadActor("daniel_gameplay_bridge.lua")

t[#t+1] = LoadActor("dan_overlay_gameplay.lua")

t[#t + 1] = LoadActor("mma_gameplay.lua")

return t