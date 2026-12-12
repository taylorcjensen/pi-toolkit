-- Only fixed navigation/List commands reach Cmd. Object export uses its read API.
-- Returned names, command rows, and other show data are never executed.
local classes = {Fixture=true, Channel=true, Group=true, Preset=true, Sequence=true,
    Macro=true, Plugin=true, Layout=true, Appearance=true}
local function hex(value)
    return (tostring(value):gsub('.', function(byte) return string.format('%02x', string.byte(byte)) end))
end
local function checked(command)
    local status = Cmd(command)
    assert(status == 'OK', command .. ': ' .. tostring(status))
end

return function(action, selector, prefix, directory, expected_pool)
    assert(prefix:match('^MAREAD_%x+$'), 'Invalid feedback prefix')
    local ok, message = pcall(function()
        local class, rest = selector:match('^(%a+) (.+)$')
        assert(classes[class] and rest and rest:gsub('Thru', ''):match('^[%d%. +]*$'), 'Invalid inspection selector')
        assert(tostring(DataPool():Get('No')) == expected_pool, 'Active DataPool changed during inspection')
        if action == 'children' then
            assert(rest:match('^%d[%d%.]*$'), 'Child inspection requires one numeric object')
            local listed, list_error = pcall(function()
                checked('ChangeDestination ' .. selector)
                checked('List')
            end)
            local restored, restore_error = pcall(checked, 'ChangeDestination Root')
            assert(restored, 'Could not restore Root: ' .. tostring(restore_error))
            assert(listed, tostring(list_error))
        elseif action == 'export' then
            assert(directory and directory:match('^/') and directory:match('/read%-%x+/exports$'), 'Invalid fresh artifact directory')
            local objects = ObjectList(selector)
            assert(type(objects) == 'table', 'ObjectList returned nil during export')
            local index = 0
            for _, object in pairs(objects) do
                index = index + 1
                assert(index <= 1000, 'Too many objects; select a smaller range')
                local filename = 'object-' .. index .. '.xml'
                assert(object:Export(directory, filename), 'Object export failed: ' .. filename)
            end
        else
            error('Unsupported read action')
        end
    end)
    if ok then Printf(prefix .. ' DONE')
    else Printf(prefix .. ' ERROR ' .. hex(tostring(message):gsub('^.-:%d+: ?', ''):sub(1, 80))) end
end
