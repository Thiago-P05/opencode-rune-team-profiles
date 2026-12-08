--!strict
-- JSON for the profile bridge: the host gives plugins no codec for a process's output.
-- Decodes `null` as `nil`; encodes a table with a first item as an array, any other as an object.

local json = {}

local ESCAPES: { [string]: string } = {
    ['"'] = '\\"',
    ["\\"] = "\\\\",
    ["\b"] = "\\b",
    ["\f"] = "\\f",
    ["\n"] = "\\n",
    ["\r"] = "\\r",
    ["\t"] = "\\t",
}

local UNESCAPES: { [string]: string } = {
    ['"'] = '"',
    ["\\"] = "\\",
    ["/"] = "/",
    b = "\b",
    f = "\f",
    n = "\n",
    r = "\r",
    t = "\t",
}

local function quote(text: string): string
    local body = string.gsub(text, '[%c"\\]', function(char: string): string
        return ESCAPES[char] or string.format("\\u%04x", string.byte(char))
    end)
    return '"' .. body .. '"'
end

local function encode(value: any): string
    local kind = type(value)
    if kind == "string" then
        return quote(value)
    end
    if kind == "number" or kind == "boolean" then
        return tostring(value)
    end
    if kind ~= "table" then
        error("JSON: tipo no admitido " .. kind, 0)
    end
    local parts: { string } = {}
    if value[1] ~= nil then
        for _, item in ipairs(value) do
            table.insert(parts, encode(item))
        end
        return "[" .. table.concat(parts, ",") .. "]"
    end
    local keys: { string } = {}
    for key in value do
        table.insert(keys, key)
    end
    table.sort(keys)
    for _, key in keys do
        table.insert(parts, quote(key) .. ":" .. encode(value[key]))
    end
    return "{" .. table.concat(parts, ",") .. "}"
end

json.encode = encode

function json.decode(text: string): any
    local at = 1

    local function fail(): never
        error("JSON inválido (posición " .. at .. ")", 0)
    end

    local function skip()
        at = string.find(text, "[^ \t\r\n]", at) or (#text + 1)
    end

    local function peek(): string
        skip()
        return string.sub(text, at, at)
    end

    local function readString(): string
        local out: { string } = {}
        at += 1
        while true do
            local stop = string.find(text, '[\\"]', at)
            if stop == nil then
                fail()
            end
            local found = stop :: number
            table.insert(out, string.sub(text, at, found - 1))
            if string.sub(text, found, found) == '"' then
                at = found + 1
                return table.concat(out)
            end
            local escape = string.sub(text, found + 1, found + 1)
            if escape == "u" then
                local code = tonumber(string.sub(text, found + 2, found + 5), 16)
                if code == nil then
                    fail()
                end
                local point = code :: number
                at = found + 6
                -- A surrogate pair is one character.
                if point >= 0xD800 and point <= 0xDBFF and string.sub(text, at, at + 1) == "\\u" then
                    local low = tonumber(string.sub(text, at + 2, at + 5), 16)
                    if low ~= nil and low >= 0xDC00 and low <= 0xDFFF then
                        point = 0x10000 + (point - 0xD800) * 0x400 + (low - 0xDC00)
                        at += 6
                    end
                end
                table.insert(out, utf8.char(point))
            else
                table.insert(out, UNESCAPES[escape] or fail())
                at = found + 2
            end
        end
    end

    local function readValue(): any
        local char = peek()
        if char == '"' then
            return readString()
        end
        if char == "{" then
            local object: { [string]: any } = {}
            at += 1
            if peek() == "}" then
                at += 1
                return object
            end
            while true do
                if peek() ~= '"' then
                    fail()
                end
                local key = readString()
                if peek() ~= ":" then
                    fail()
                end
                at += 1
                object[key] = readValue()
                local separator = peek()
                at += 1
                if separator == "}" then
                    return object
                elseif separator ~= "," then
                    fail()
                end
            end
        end
        if char == "[" then
            local array: { any } = {}
            local count = 0
            at += 1
            if peek() == "]" then
                at += 1
                return array
            end
            while true do
                count += 1
                array[count] = readValue()
                local separator = peek()
                at += 1
                if separator == "]" then
                    return array
                elseif separator ~= "," then
                    fail()
                end
            end
        end
        local word = string.match(text, "^[%a]+", at)
        if word == "true" or word == "false" or word == "null" then
            at += #word
            if word == "null" then
                return nil
            end
            return word == "true"
        end
        local digits = string.match(text, "^-?%d+%.?%d*[eE]?[+-]?%d*", at)
        local number = digits and tonumber(digits)
        if digits == nil or number == nil then
            fail()
        end
        at += #(digits :: string)
        return number
    end

    local value = readValue()
    skip()
    if at <= #text then
        fail()
    end
    return value
end

return json
